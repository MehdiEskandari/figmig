import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { parseAst } from 'rolldown/parseAst';
import { createInspectorAppearanceRecordPlan } from './inspector-appearance-record-plan.js';
import { createInspectorAppearanceCapture } from './inspector-appearance-capture.js';
import { createInspectorAppearanceNativeCommands } from './inspector-appearance-native-commands.js';
import { createInspectorAppearanceLocalRecord } from './inspector-appearance-local-record.js';
import { createInspectorAppearanceTransaction } from './inspector-appearance-transaction.js';
import { createLocalObjectRecordUtils } from './local-object-record-utils.js';
import { createSceneHierarchyModel, createLiveSceneHierarchyView, sceneNodeKey } from './scene-hierarchy-model.js';
import { computeAutoLayoutReflow, resolveAutoLayoutSpec } from './auto-layout-reflow-utils.js';
import { explicitAutoLayoutMode, resolveAutoLayoutChildContext } from './auto-layout-child-utils.js';
import { inferLegacyAutoLayoutAlignment } from './auto-layout-alignment-utils.js';
import { applyTypographyDraftToLocalTextRecord } from './typography-mutation-utils.js';
import { resizeAffineRecordDimensions } from './multi-selection-transform-utils.js';
import { decodedCornerRadiiValues } from './corner-smoothing-geometry.js';
import { variableModeEntriesWithOverride } from './variable-mode-override.js';
import { resolveVariableBoundNode } from '../data/variable-consumption.js';
import { resolveActiveVariableModes } from '../data/variable-mode-resolution.js';
import { planInspectorRecords } from './inspector-record-plan.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8'), functions = new Map();
function visit(node) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'FunctionDeclaration' && node.id) functions.set(node.id.name, source.slice(node.start, node.end));
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') visit(value);
  }
}
visit(parseAst(source));
const native = (name, env) => {
  assert.ok(functions.has(name), `actual native ${name}`);
  return Function('env', `with(env){return (${functions.get(name)});}`)(env);
};
const clone = value => JSON.parse(JSON.stringify(value));
const equivalent = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const roundMetric = value => Math.round(value * 100) / 100;
const noop = () => {};
const binding = (field, aliasId) => ({ field, value: { type: 'VARIABLE_ALIAS', aliasId } });
const layout = { layoutMode: 'HORIZONTAL', primaryAxisAlignItems: 'MIN', counterAxisAlignItems: 'MIN',
  primaryAxisSizingMode: 'AUTO', counterAxisSizingMode: 'FIXED', layoutSizingHorizontal: 'HUG', layoutSizingVertical: 'FIXED',
  paddingLeft: 10, paddingRight: 10, paddingTop: 10, paddingBottom: 10, itemSpacing: 10 };

function harness() {
  const page = { id: 'page', type: 'PAGE', topLevelIds: ['frame', 'other'] };
  const doc = (id, parentId, extra = {}) => ({ id, parentId, pageId: page.id, type: 'RECTANGLE',
    x: 10, y: 10, width: 30, height: 30, opacity: 0.8, visible: true,
    cornerRadii: { topLeft: 2.125, topRight: 7.25, bottomRight: 4.5, bottomLeft: 9.75 },
    fills: [{ type: 'SOLID', color: '#123456' }], custom: { unchanged: [id] }, ...extra });
  const documents = new Map([
    doc('frame', page.id, { type: 'FRAME', x: 0, y: 0, width: 100, height: 60, ...layout,
      variableBindings: [binding('STACK_SPACING', 'gap')] }),
    doc('child', 'frame', { sort_index: 0, parentPosition: 'idx:00000000' }),
    doc('other', page.id, { x: 400, y: 200 }),
  ].map(record => [record.id, record]));
  const state = { pageId: page.id, localObjects: [] }, events = [], versions = new Map();
  const local = createLocalObjectRecordUtils({ state, pageById: new Map([[page.id, page]]), currentPage: () => page,
    sanitizeLocalObjectParentId: id => id, worldRectForItem: record => record,
    currentPageBackgroundColor: () => '#FFFFFF', rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }),
  });
  state.localObjects = [local.normalizeLocalObjectRecord({
    id: 'local', pageId: page.id, kind: 'frame', parentId: 'frame', parentOwner: 'document', x: 50, y: 10,
    width: 40, height: 40, opacity: 0.6, blendMode: 'SCREEN', blendModeApplied: true,
    ...layout, layoutSizingHorizontal: 'FIXED', primaryAxisSizingMode: 'FIXED',
    paddingLeft: 0, paddingRight: 0, paddingTop: 0, paddingBottom: 0,
    sort_index: 1, parentPosition: 'idx:00000001', custom: { unchanged: ['local'] },
    cornerRadii: { topLeft: 1.25, topRight: 2.5, bottomRight: 3.75, bottomLeft: 5 },
    variableBindings: [binding('WIDTH', 'width'), binding('OPACITY', 'opacity')],
    variableModeBySet: [{ setId: 'theme', modeId: 'light' }],
  }), local.normalizeLocalObjectRecord({ id: 'nested', pageId: page.id, kind: 'rectangle', parentId: 'local', parentOwner: 'local',
    x: 0, y: 0, width: 20, height: 20, custom: { unchanged: ['nested'] } })];
  const localRecords = createInspectorAppearanceLocalRecord({ projectLocal: local.inspectorNodeForLocalObject, normalizeLocal: local.normalizeLocalObjectRecord });
  const read = (owner, id) => ({ owner, id, record: owner === 'document' ? documents.get(id) : state.localObjects.find(record => record.id === id),
    version: versions.get(sceneNodeKey(owner, id)) || 0 });
  const project = (owner, record) => owner === 'document' ? record : localRecords.read(record);
  const hierarchy = () => createSceneHierarchyModel({ pageId: page.id, documentById: documents,
    documentChildrenByParent: new Map([[page.id, page.topLevelIds], ['frame', ['child']]]), localObjects: state.localObjects,
    rootDocumentIds: page.topLevelIds });
  const capture = createInspectorAppearanceCapture({ readTarget: read, projectTarget: project,
    readRadii: decodedCornerRadiiValues, cloneRecord: (_owner, record) => clone(record),
    getHierarchy: hierarchy, layout: entry => resolveAutoLayoutSpec(project(entry.owner, entry.record)) });
  const select = (keys, options) => {
    const entries = keys.map(key => {
      const [owner, sourceId] = key.split(':');
      return { key, owner, sourceId, pageId: page.id, record: read(owner, sourceId).record };
    });
    return capture({ entries, primary: entries.at(-1) }, options);
  };
  const env = { state, nodeById: documents, pageById: new Map([[page.id, page]]),
    childrenById: new Map([[page.id, page.topLevelIds], ['frame', ['child']]]), ...local,
    createSceneHierarchyModel, createLiveSceneHierarchyView, sceneNodeKey, computeAutoLayoutReflow,
    explicitAutoLayoutMode, resolveAutoLayoutChildContext, inferLegacyAutoLayoutAlignment, applyTypographyDraftToLocalTextRecord, resizeAffineRecordDimensions,
    currentPage: () => page, layerTreeSceneOrderFromPageRoots: ids => ids, localObjectForId: id => read('local', id).record,
    nodeEffectivelyVisible: node => node.visible !== false, cloneNodeRecord: clone, roundMetric,
    documentRecordsEquivalent: equivalent, planInspectorRecords,
    inspectorRecordBatchDepth: 0, pendingSoftDeriveNodeIds: [],
    withRealtimeNodeMirrorSuppressed: run => run(), withLocalHistorySuppressed: run => run(),
    syncNodeRecord(id, record) { events.push(['write', 'document', id]);documents.set(id, record);return true; },
    mirrorNodeMutationBatchToRealtime: entries => events.push(['realtime', entries.map(entry => entry.nodeId)]),
    publishContextMenu: () => events.push(['publication', 'context']),
    immediateLocalPresentation: { guardInteraction: options => options.isCurrent() },
    pageBounds: () => ({ x: 0, y: 0, width: 500, height: 500 }), preserveViewportAfterBoundsOriginShift: noop,
    clearDerivedNodeCaches: noop, invalidateImmediateLocalObjectBranchCaches: noop, syncSceneMetadata: noop,
    immediatePresentationRecordTransition: (owner, targetId, previousRecord, record) => ({ owner, targetId, previousRecord, record }),
    publishImmediateLocalObjectPresentation: () => { events.push(['publication', 'local']);return true; },
    publishImmediateDocumentPresentation: () => { events.push(['publication', 'document']);return true; },
    persistLocalScene: () => events.push(['persist']),
  };
  for (const name of ['autoLayoutInfo', 'autoLayoutVisibleChildren', 'createAutoLayoutReflowHierarchyModel',
    'currentAutoLayoutReflowHierarchyView', 'autoLayoutPaintGeometry', 'autoLayoutReflowEntriesForDraft', 'localObjectFromInspectorDraft',
    'prepareInspectorRecordPlan', 'installInspectorRecordPlan', 'publishInspectorRecordPlan', 'syncInspectorSelectionRecordsFast']) env[name] = native(name, env);
  const commands = createInspectorAppearanceNativeCommands({ readRadii: decodedCornerRadiiValues, withRoundedRectPath: node => node,
    roundMetric, blendModes: ['NORMAL', 'SCREEN'], localRecords, resolveNodeBindings: node => node,
    activeVariableModes: () => new Map(), resolveBindingScalar: () => true });
  const ports = { readTarget: read, projectTarget: project, localRecords,
    localReflowDraft: env.localObjectFromInspectorDraft, reflow: env.autoLayoutReflowEntriesForDraft };
  const plan = createInspectorAppearanceRecordPlan(ports);
  const records = () => clone({ documents: [...documents], locals: state.localObjects });
  return { page, documents, state, versions, events, local, localRecords, read, project, select, env, commands, ports, plan, records };
}
const current = { isCurrent: () => true };

test('real mixed opacity plan preserves complete source records and scalar capture never traverses/reflows descendants', () => {
  const h = harness(), captured = h.select(['document:child', 'local:local']), before = h.records();
  const plan = createInspectorAppearanceRecordPlan({ ...h.ports, reflow() { assert.fail('scalar must not reflow'); },
    localReflowDraft() { assert.fail('scalar must not run the geometry converter'); } });
  const result = plan(captured, h.commands.numeric('opacity', { kind: 'value', value: 32.5 }), current);
  assert.ok(result);assert.deepEqual([...result.documentRecords.keys()], ['child']);
  assert.deepEqual([...result.localRecords.keys()], ['local']);
  const document = result.documentRecords.get('child'), local = result.localRecords.get('local');
  assert.equal(document.opacity, 0.325);assert.equal(local.opacity, 0.325);
  assert.strictEqual(document.custom, h.documents.get('child').custom);
  assert.strictEqual(local.custom, h.read('local', 'local').record.custom);
  assert.deepEqual(local.variableBindings, [binding('WIDTH', 'width')]);
  assert.equal(local.x, before.locals[0].x);assert.equal(local.width, before.locals[0].width);
  assert.deepEqual(h.records(), before);assert.deepEqual(h.events, []);
});

test('corner deltas use each captured original tuple across acknowledged previews, never the latest preview radii', () => {
  const h = harness(), captured = h.select(['document:child', 'local:local']);
  for (const delta of [3, 6, -5]) {
    const result = h.plan(captured, h.commands.numeric('cornerRadius', { kind: 'delta', value: delta }), current);
    assert.ok(result);
    for (const baseline of captured.selected) {
      const record = (baseline.owner === 'document' ? result.documentRecords : result.localRecords).get(baseline.id);
      const clamped = roundMetric(Math.max(delta, -Math.min(...baseline.cornerRadii)));
      assert.deepEqual(Object.values(decodedCornerRadiiValues(record)), baseline.cornerRadii.map(value => Math.max(0, roundMetric(value + clamped))));
      if (baseline.owner === 'document') h.documents.set(baseline.id, record);
      else h.state.localObjects = h.state.localObjects.map(value => value.id === record.id ? record : value);
      h.versions.set(baseline.key, delta);
    }
  }
});

test('local Blend removal uses explicit owned deletion and retains unowned metadata/geometry; selected noops remain sink-owned', () => {
  const h = harness(), captured = h.select(['local:local']);
  const removed = h.plan(captured, h.commands.record({ kind: 'blend-remove' }), current).localRecords.get('local');
  assert.equal(Object.hasOwn(removed, 'blendMode'), false);assert.equal(Object.hasOwn(removed, 'blendModeApplied'), false);
  assert.strictEqual(removed.variableBindings, h.read('local', 'local').record.variableBindings);
  assert.equal(removed.x, h.read('local', 'local').record.x);
  const noOp = h.plan(captured, { mutate: node => node, ownedFields: [] }, current);
  assert.strictEqual(noOp.localRecords.get('local'), h.read('local', 'local').record);
  const prepared = h.env.prepareInspectorRecordPlan(noOp.documentRecords, noOp.localRecords, {
    ...current, willWrite() { assert.fail('unchanged is not a write or history commit'); } });
  assert.equal(prepared.changes.length, 0);
});

test('colliding document/local IDs retain separate draft identities and already-normalized local noops', () => {
  const h = harness();
  h.documents.set('local', { ...h.documents.get('child'), id: 'local' });
  const captured = h.select(['document:local', 'local:local']);
  const result = h.plan(captured, h.commands.record({ kind: 'blend-set', value: 'SCREEN' }), current);
  assert.ok(result);assert.equal(result.documentRecords.size, 1);assert.equal(result.localRecords.size, 1);
  assert.notStrictEqual(result.documentRecords.get('local'), result.localRecords.get('local'));
  assert.equal(result.documentRecords.get('local').blendModeApplied, true);
  assert.strictEqual(result.localRecords.get('local'), h.read('local', 'local').record);
  assert.deepEqual(result.documentRecords.get('local').custom, { unchanged: ['child'] });
  assert.deepEqual(result.localRecords.get('local').custom, { unchanged: ['local'] });
});

test('cold invalid/scope/port paths do no catalog/source work', () => {
  const h = harness(), captured = h.select(['document:child']), mutation = h.commands.numeric('opacity', { kind: 'value', value: 10 });
  const plan = createInspectorAppearanceRecordPlan({ ...h.ports, readTarget() { assert.fail('cold read'); } });
  for (const [capture, value, options] of [[captured, mutation, {}], [captured, mutation, { isCurrent: () => false }],
    [null, mutation, current], [captured, null, current], [captured, mutation, { ...current, modeReflow: 'yes' }]])
    assert.equal(plan(capture, value, options), null);
  assert.throws(() => createInspectorAppearanceRecordPlan({}), /native read/);
});

test('missing, duplicate, mismatched and foreign captured targets reject before any mutation, including unselected reflow dependencies', () => {
  for (const fault of ['missing', 'foreign', 'duplicate', 'baseline', 'primary', 'owner', 'version', 'extra-scalar']) {
    const h = harness(), captured = h.select(['document:child', 'local:local']);
    let damaged = captured, ports = h.ports;
    if (fault === 'missing') h.documents.delete('child');
    if (fault === 'foreign') h.documents.set('child', { ...h.documents.get('child'), pageId: 'other' });
    if (fault === 'duplicate') damaged = { ...captured, targets: [...captured.targets, captured.targets[0]] };
    if (fault === 'baseline') damaged = { ...captured, selected: [...captured.selected, captured.selected[0]] };
    if (fault === 'primary') damaged = { ...captured, primaryKey: 'document:other' };
    if (fault === 'owner' || fault === 'version') ports = { ...ports, readTarget: (owner, id) => ({ ...h.read(owner, id),
      ...(fault === 'owner' ? { owner: 'unknown' } : { version: null }) }) };
    if (fault === 'extra-scalar') damaged = { ...captured, targets: [...captured.targets, ...h.select(['document:other']).targets] };
    assert.equal(createInspectorAppearanceRecordPlan(ports)(damaged, { mutate() { assert.fail(`partial mutation ${fault}`); }, ownedFields: [] }, current), null, fault);
  }
  const h = harness(), captured = h.select(['document:frame'], { modeReflow: true });
  h.state.localObjects = h.state.localObjects.filter(record => record.id !== 'nested');
  assert.equal(h.plan(captured, { mutate() { assert.fail('dependency omitted'); }, ownedFields: [] }, { ...current, modeReflow: true }), null);
});

test('projection, mutation and normalization source/version or scope reentry cannot return a partial plan', () => {
  for (const stage of ['project', 'mutate', 'normalize']) for (const damage of ['record', 'version', 'scope']) {
    const h = harness(), captured = h.select(['document:child', 'local:local']);let active = true;
    const retire = () => {
      if (damage === 'record') h.documents.set('child', { ...h.documents.get('child') });
      if (damage === 'version') h.versions.set('document:child', 1);
      if (damage === 'scope') active = false;
    };
    const plan = createInspectorAppearanceRecordPlan({ ...h.ports,
      projectTarget(owner, record) { if (stage === 'project') retire();return h.project(owner, record); },
      localRecords: { write(...args) { if (stage === 'normalize') retire();return h.localRecords.write(...args); } } });
    assert.equal(plan(captured, { mutate(node) { if (stage === 'mutate') retire();return { ...node, opacity: 0.1 }; }, ownedFields: ['opacity'] },
      { isCurrent: () => active }), null, `${stage}/${damage}`);
    assert.deepEqual(h.events, []);
  }
});

test('borrowed projections, invalid mutation drafts and local normalization failure reject both owners together', () => {
  for (const stage of ['project', 'mutate', 'normalize']) {
    const h = harness(), captured = h.select(['document:child', 'local:local']), before = h.records();
    const plan = createInspectorAppearanceRecordPlan({ ...h.ports,
      projectTarget: (owner, record) => stage === 'project' && owner === 'local' ? h.documents.get('child') : h.project(owner, record),
      localRecords: stage === 'normalize' ? { write: () => null } : h.localRecords });
    assert.equal(plan(captured, { mutate: node => stage === 'mutate' && node.sourceLocalObjectId ? { ...node, pageId: 'foreign' } : { ...node, opacity: 0.1 },
      ownedFields: ['opacity'] }, current), null);
    assert.deepEqual(h.records(), before);
  }
});

test('mode reflow uses actual native mixed solver and retains selected local mode metadata plus resolved geometry', () => {
  const h = harness(), captured = h.select(['document:frame', 'local:local'], { modeReflow: true }), before = h.records();
  const calls = [], reflow = h.ports.reflow;
  const plan = createInspectorAppearanceRecordPlan({ ...h.ports, reflow(root, options) {
    calls.push([options.rootOwner, options.rootId]);assert.equal(options.includeAncestors, false);
    assert.ok(options.documentDrafts.has('frame'));assert.ok(options.localDrafts.has('local'));
    return reflow(root, options);
  } });
  const mutation = { ownedFields: ['variableModeBySet'], mutate(node) {
    const next = { ...node, variableModeBySet: variableModeEntriesWithOverride(node.variableModeBySet, 'theme', 'dark') };
    return resolveVariableBoundNode(next, new Map([['theme', 'dark']]), { resolveAlias: id => ({ gap: 20, width: 80, opacity: 0.6 })[id] });
  } };
  const result = plan(captured, mutation, { ...current, modeReflow: true });
  assert.ok(result);assert.deepEqual(calls, [['document', 'frame'], ['local', 'local']]);
  assert.equal(result.documentRecords.get('frame').width, 150);
  assert.equal(result.localRecords.get('local').width, 80);
  assert.equal(result.localRecords.get('local').x, 60);
  assert.deepEqual(result.localRecords.get('local').variableModeBySet, [{ setId: 'theme', modeId: 'dark' }]);
  assert.deepEqual(result.localRecords.get('local').variableBindings, before.locals[0].variableBindings);
  assert.deepEqual(result.localRecords.get('local').custom, before.locals[0].custom);
  assert.ok(!result.documentRecords.has('other'));
  assert.deepEqual(h.records(), before);assert.deepEqual(h.events, []);
});

test('two-stage mode plans resolve parent/child inheritance only after all selected overrides exist, in either selection order', () => {
  for (const keys of [['document:frame', 'document:child'], ['document:child', 'document:frame']]) {
    const h = harness(), dark = [{ setId: 'theme', modeId: 'dark' }];
    h.page.variableModeBySet = [{ setId: 'theme', modeId: 'light' }];
    h.documents.set('frame', { ...h.documents.get('frame'), variableModeBySet: dark });
    h.documents.set('child', { ...h.documents.get('child'), width: 80, variableModeBySet: dark,
      variableBindings: [binding('WIDTH', 'width')] });
    const captured = h.select(keys, { modeReflow: true }), events = [];
    const mutation = { ownedFields: ['variableModeBySet'], mutate() { assert.fail('batch cannot use per-node stage-and-resolve shortcut'); },
      stage(node) { events.push(`stage:${node.id}`);return { ...node, variableModeBySet: variableModeEntriesWithOverride(node.variableModeBySet, 'theme', 'INHERIT') }; },
      resolve(node, staged) {
        events.push(`resolve:${node.id}`);assert.equal(staged.size, 2);
        assert.deepEqual(staged.get('document:frame').variableModeBySet, []);assert.deepEqual(staged.get('document:child').variableModeBySet, []);
        const modes = resolveActiveVariableModes(node, { nodeById: { get: id => staged.get(`document:${id}`) || h.documents.get(id) },
          pageById: new Map([['page', h.page]]) });
        return resolveVariableBoundNode(node, modes, { resolveAlias: id => ({ numberValue: id === 'width' ? (modes.get('theme') === 'light' ? 40 : 80) : 10 }) });
      },
    };
    const result = h.plan(captured, mutation, { ...current, modeReflow: true });assert.ok(result);
    assert.ok(events.slice(0, 2).every(event => event.startsWith('stage:')));
    assert.equal(result.documentRecords.get('child').width, 40);
    assert.deepEqual(result.documentRecords.get('frame').variableModeBySet, []);
    assert.deepEqual(result.documentRecords.get('child').variableModeBySet, []);
    assert.equal(h.documents.get('child').width, 80);
  }
});

test('incomplete hooks and retired or invalid staging reject before resolving any selected source', () => {
  for (const fault of ['missing-resolve', 'missing-stage', 'record', 'version', 'scope', 'foreign']) {
    const h = harness(), captured = h.select(['document:frame', 'local:local'], { modeReflow: true });let active = true, resolutions = 0;
    const mutation = { ownedFields: ['variableModeBySet'], mutate() { assert.fail('single-target fallback'); },
      stage(node) {
        if (fault === 'record') h.documents.set('frame', { ...h.documents.get('frame') });
        if (fault === 'version') h.versions.set('document:frame', 2);
        if (fault === 'scope') active = false;
        return fault === 'foreign' ? { ...node, pageId: 'foreign' } : node;
      }, resolve(node) { resolutions++;return node; } };
    if (fault === 'missing-resolve') delete mutation.resolve;
    if (fault === 'missing-stage') delete mutation.stage;
    assert.equal(h.plan(captured, mutation, { isCurrent: () => active, modeReflow: true }), null, fault);
    assert.equal(resolutions, 0);assert.deepEqual(h.events, []);
  }
});

test('overlapping roots reflow from complete seeded drafts while explicit local owned deletion survives the native original-record converter', () => {
  const h = harness(), captured = h.select(['local:local', 'document:frame'], { modeReflow: true });
  let mutations = 0;
  const mutation = { ownedFields: ['variableModeBySet', 'blendMode', 'blendModeApplied'], mutate(node) {
    mutations++;
    const draft = { ...node };delete draft.variableModeBySet;delete draft.blendMode;delete draft.blendModeApplied;return draft;
  } };
  const result = h.plan(captured, mutation, { ...current, modeReflow: true });
  assert.ok(result);assert.equal(mutations, 2, 'each selected source policy runs once, not again for parent reflow');
  const local = result.localRecords.get('local');
  for (const field of mutation.ownedFields) assert.equal(Object.hasOwn(local, field), false, field);
  assert.deepEqual(local.variableBindings, h.read('local', 'local').record.variableBindings);
  assert.equal(h.read('local', 'local').record.blendMode, 'SCREEN');
  const missingConverter = createInspectorAppearanceRecordPlan({ ...h.ports, localReflowDraft: null });
  assert.equal(missingConverter(captured, mutation, { ...current, modeReflow: true }), null);
  assert.equal(mutations, 2, 'missing native geometry preparation rejects before any mutation policy');
});

test('reflow rejects absent/uncaptured/duplicate/foreign results and reentrant dependency replacement before installation', () => {
  for (const fault of ['unknown', 'duplicate', 'foreign', 'missing', 'replaced', 'deleted', 'map-write']) {
    const h = harness(), captured = h.select(['document:frame'], { modeReflow: true });
    const plan = createInspectorAppearanceRecordPlan({ ...h.ports, reflow(_root, options) {
      const entry = { owner: 'local', localObjectId: 'nested', object: { ...h.read('local', 'nested').record } };
      if (fault === 'unknown') return [{ owner: 'document', nodeId: 'other', node: h.documents.get('other') }];
      if (fault === 'duplicate') return [entry, entry];
      if (fault === 'foreign') return [{ ...entry, object: { ...entry.object, pageId: 'foreign' } }];
      if (fault === 'missing') return null;
      if (fault === 'replaced') h.state.localObjects = h.state.localObjects.map(record => record.id === 'nested' ? { ...record } : record);
      if (fault === 'deleted') h.documents.delete('child');
      if (fault === 'map-write') options.documentDrafts.set('other', h.documents.get('other'));
      return [entry];
    } });
    assert.equal(plan(captured, { mutate: node => node, ownedFields: [] }, { ...current, modeReflow: true }), null, fault);
    assert.deepEqual(h.events, []);
  }
});

test('actual native sink preflights complete mixed plan before writes and acknowledges before any publication', () => {
  for (const accepted of [false, true]) {
    const h = harness(), captured = h.select(['document:child', 'local:local']), before = h.records();
    const plan = h.plan(captured, h.commands.numeric('opacity', { kind: 'value', value: 25 }), current);
    const result = h.env.syncInspectorSelectionRecordsFast(plan.documentRecords, plan.localRecords, { ...current, persist: false,
      kind: 'appearance', willWrite(changes) { h.events.push(['preflight', changes.map(entry => `${entry.owner}:${entry.id}`)]);return accepted; },
      acknowledge(changes) {
        for (const change of changes) assert.strictEqual(h.read(change.owner, change.id).record, change.record);
        h.events.push(['acknowledge']);return true;
      } });
    assert.equal(result, accepted);assert.deepEqual(h.events[0], ['preflight', ['document:child', 'local:local']]);
    if (!accepted) { assert.deepEqual(h.records(), before);assert.equal(h.events.length, 1); }
    else {
      const ack = h.events.findIndex(event => event[0] === 'acknowledge');assert.ok(ack > 0);
      assert.ok(h.events.every((event, index) => !['publication', 'realtime', 'persist'].includes(event[0]) || index > ack));
    }
  }
});

test('actual transaction accepts repeated planned previews, commits once, and refuses remote replacement without stale write', () => {
  for (const retire of [false, true]) {
    const h = harness(), captured = h.select(['document:child', 'local:local']);
    const context = { available: true, editable: true, scopeKey: 'doc/actor', pageId: 'page', pageRevision: 1, selectionKey: 'mixed' };
    const tx = createInspectorAppearanceTransaction({ getContext: () => context, capture: () => captured,
      readTarget: h.read, canEdit: () => true, prepare() { h.events.push(['prepare']);return true; },
      apply(captured, value, metadata) {
        const plan = h.plan(captured, h.commands.numeric('opacity', value), metadata);
        return !!plan && h.env.syncInspectorSelectionRecordsFast(plan.documentRecords, plan.localRecords,
          { ...metadata, kind: 'appearance', persist: false });
      }, terminal(_captured, metadata) { h.events.push(['terminal', metadata.phase]);return metadata.isCurrent(); },
    });
    const operation = () => ({ ...context, isCurrent: () => true });
    const token = tx.begin('opacity', 'input', operation());assert.ok(token);
    assert.equal(tx.preview(token, { kind: 'value', value: 30 }, operation()), true);
    assert.equal(tx.preview(token, { kind: 'value', value: 45 }, operation()), true);
    assert.equal(h.events.filter(event => event[0] === 'prepare').length, 1);
    if (retire) {
      const replacement = { ...h.documents.get('child'), opacity: 0.9 };h.documents.set('child', replacement);
      const before = h.records();assert.equal(tx.preview(token, { kind: 'value', value: 60 }, operation()), false);
      assert.deepEqual(h.records(), before);assert.strictEqual(h.documents.get('child'), replacement);
      assert.equal(tx.result(token).status, 'released');
    } else {
      assert.equal(tx.finish(token, 'commit', operation()), true);assert.equal(tx.result(token).status, 'committed');
      assert.equal(h.events.filter(event => event[0] === 'terminal' && event[1] === 'commit').length, 1);
      assert.equal(h.documents.get('child').opacity, 0.45);assert.equal(h.read('local', 'local').record.opacity, 0.45);
    }
  }
});
