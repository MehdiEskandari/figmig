import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAst } from 'rolldown/parseAst';
import { createInspectorAppearanceFixture, materializeInspectorAppearanceRecords } from './editor-react-inspector-appearance-capture.mjs';
import { createInspectorAppearanceVariablesFixture, inspectorAppearanceVariablesUrl, assertInspectorAppearanceVariablesFixture,
  APPEARANCE_VARIABLES_NAME, APPEARANCE_VARIABLES_MARKER, APPEARANCE_VARIABLES_PAGE,
  APPEARANCE_VARIABLES_COLLECTION, APPEARANCE_VARIABLES_COMPACT, APPEARANCE_VARIABLES_WIDE } from './editor-react-inspector-appearance-variables.mjs';
import { createVariableResolver, createVariableIdentityMap } from '../apps/viewer_app/data/variable-resolver.js';
import { resolveActiveVariableModes, resolveInheritedVariableModes } from '../apps/viewer_app/data/variable-mode-resolution.js';
import { resolveVariableBoundNode, variableBindingScalar } from '../apps/viewer_app/data/variable-consumption.js';
import { createInspectorAppearanceVisibilityCatalog } from '../apps/viewer_app/viewer-app/inspector-appearance-visibility-catalog.js';
import { createInspectorAppearancePresentation } from '../apps/viewer_app/viewer-app/inspector-appearance-presentation.js';
import { createInspectorAppearanceCapture } from '../apps/viewer_app/viewer-app/inspector-appearance-capture.js';
import { createInspectorAppearanceRecordPlan } from '../apps/viewer_app/viewer-app/inspector-appearance-record-plan.js';
import { createInspectorAppearanceNativeCommands } from '../apps/viewer_app/viewer-app/inspector-appearance-native-commands.js';
import { createInspectorAppearanceLocalRecord } from '../apps/viewer_app/viewer-app/inspector-appearance-local-record.js';
import { createLocalObjectRecordUtils } from '../apps/viewer_app/viewer-app/local-object-record-utils.js';
import { createSceneHierarchyModel, createLiveSceneHierarchyView, sceneNodeKey } from '../apps/viewer_app/viewer-app/scene-hierarchy-model.js';
import { computeAutoLayoutReflow, resolveAutoLayoutSpec } from '../apps/viewer_app/viewer-app/auto-layout-reflow-utils.js';
import { explicitAutoLayoutMode, resolveAutoLayoutChildContext } from '../apps/viewer_app/viewer-app/auto-layout-child-utils.js';
import { inferLegacyAutoLayoutAlignment } from '../apps/viewer_app/viewer-app/auto-layout-alignment-utils.js';
import { applyTypographyDraftToLocalTextRecord } from '../apps/viewer_app/viewer-app/typography-mutation-utils.js';
import { resizeAffineRecordDimensions } from '../apps/viewer_app/viewer-app/multi-selection-transform-utils.js';
import { decodedCornerRadiiValues } from '../apps/viewer_app/viewer-app/corner-smoothing-geometry.js';
import { variableModeEntriesWithOverride, variableModeOverrideRequiresAutoLayoutReflow } from '../apps/viewer_app/viewer-app/variable-mode-override.js';
import { appearanceVariableBindingForProperty } from '../apps/viewer_app/inspector/appearance-variable-binding-utils.js';
import { compactPersistedNodeRecord } from '../apps/viewer_app/viewer-app/persisted-node-delta.js';

const href = 'http://127.0.0.1:8123/design/?manifest=/inspector-appearance-variables-fixture.json&audit=1';
const clone = value => JSON.parse(JSON.stringify(value));
const childrenOf = nodes => {
  const result = new Map();for (const node of nodes) result.set(node.parentId, [...result.get(node.parentId) || [], node.id]);return result;
};
function context(fixture = createInspectorAppearanceVariablesFixture()) {
  const nodes = new Map(fixture.nodes.map(node => [node.id, node])), pages = new Map(fixture.pages.map(page => [page.id, page]));
  const resolver = createVariableResolver(fixture), variables = createVariableIdentityMap(fixture.variables);
  const modes = node => resolveActiveVariableModes(node, { nodeById: nodes, pageById: pages });
  const inherited = node => resolveInheritedVariableModes(node, { nodeById: nodes, pageById: pages });
  const resolve = node => resolveVariableBoundNode(node, modes(node), { resolveAlias: resolver.resolveValue });
  const projector = createInspectorAppearancePresentation({ nodeById: nodes, childrenById: childrenOf(fixture.nodes), variableById: variables,
    variableCollectionById: new Map(fixture.variableCollections.map(collection => [collection.id, collection])),
    variableBindingRevision: () => 1, formatMetric: String, formatPercent: value => Math.round(value * 100),
    variableDisplayName: variable => variable.name, activeVariableModesForNode: modes, inheritedVariableModesForNode: inherited,
    selectionHasVariantOwner: () => false });
  return { fixture, nodes, pages, resolver, variables, modes, inherited, resolve, projector };
}

test('variable fixture is deterministic, preserves base records, and has coherent isolated world/local hierarchy', () => {
  const base = createInspectorAppearanceFixture(), fixture = createInspectorAppearanceVariablesFixture();
  assert.deepEqual(fixture, createInspectorAppearanceVariablesFixture());
  assert.deepEqual(fixture.nodes.slice(0, base.nodes.length), base.nodes);assert.deepEqual(fixture.pages[0], base.pages[0]);
  assert.deepEqual(fixture.figmigEditorState.localObjects[0], base.figmigEditorState.localObjects[0]);
  assert.equal(fixture.sourceFile, APPEARANCE_VARIABLES_NAME);assert.equal(fixture.meta.migration_fixture, APPEARANCE_VARIABLES_MARKER);
  assert.equal(fixture.figmigEditorState.fileName, APPEARANCE_VARIABLES_NAME);
  const c = context(fixture), page = c.pages.get(APPEARANCE_VARIABLES_PAGE), nodes = fixture.nodes.filter(node => node.pageId === page.id);
  assert.equal(page.nodeCount, nodes.length);assert.deepEqual(page.topLevelIds, nodes.filter(node => node.parentId === page.id).map(node => node.id));
  assert.equal(new Set(fixture.nodes.map(node => node.id)).size, fixture.nodes.length);
  for (const node of nodes) {
    const parent = c.nodes.get(node.parentId);assert.ok(parent || node.parentId === page.id);
    assert.equal(node.x, (parent?.x || 0) + node.localTransform.m02);assert.equal(node.y, (parent?.y || 0) + node.localTransform.m12);
    assert.equal(node.absoluteTransform.m02, node.x);assert.equal(node.absoluteTransform.m12, node.y);
    assert.equal(node.childCount, nodes.filter(child => child.parentId === node.id).length);
  }
});

test('actual native alias and mode resolvers match authored Boolean/numeric values and nearer explicit Layout mode', () => {
  const c = context(), before = clone(c.fixture);
  const bound = c.nodes.get('appearance-variable-bound'), numeric = c.nodes.get('appearance-variable-numeric'), frame = c.nodes.get('appearance-variable-layout');
  assert.equal(c.modes(bound).get(APPEARANCE_VARIABLES_COLLECTION), APPEARANCE_VARIABLES_WIDE);
  assert.equal(c.resolve(bound).visible, false);assert.equal(c.resolve(numeric).opacity, 0.8);assert.equal(c.resolve(numeric).cornerRadius, 12.5);
  assert.equal(c.modes(frame).get(APPEARANCE_VARIABLES_COLLECTION), APPEARANCE_VARIABLES_COMPACT);
  assert.equal(c.inherited(frame).get(APPEARANCE_VARIABLES_COLLECTION), APPEARANCE_VARIABLES_WIDE);
  assert.equal(c.resolve(frame).width, 240);assert.equal(c.resolve(frame).itemSpacing, 16);
  const compact = { ...bound, variableModeBySet: [{ setId: APPEARANCE_VARIABLES_COLLECTION, modeId: APPEARANCE_VARIABLES_COMPACT }] };
  const info = appearanceVariableBindingForProperty(compact, 'visibility');
  assert.equal(variableBindingScalar(info.binding, c.modes(compact), c.resolver.resolveValue), true);
  assert.deepEqual(c.fixture, before);
});

test('real Boolean catalog exposes only supported live rows, alias identity and native stored preview semantics', () => {
  const c = context(), catalog = createInspectorAppearanceVisibilityCatalog({ getVariables: () => c.fixture.variables,
    getCollections: () => c.fixture.variableCollections, variableById: c.variables });
  const input = { active: true, route: 'node', editable: true, node: c.nodes.get('appearance-variable-bound') };
  const value = catalog.read(input);
  assert.deepEqual(new Set(value.rows.map(row => row.id)), new Set(['appearance-boolean', 'appearance-boolean-alias']));
  assert.equal(value.rows.find(row => row.id === 'appearance-boolean').value, 'True');
  assert.equal(value.rows.find(row => row.id === 'appearance-boolean-alias').value, '');
  assert.equal(value.rows.find(row => row.id === 'appearance-boolean-alias').selected, true);
  assert.equal(value.detachable, true);assert.equal(catalog.read(input, 'no such variable').rows.length, 0);
  assert.deepEqual(catalog.read(input, 'Visible alias').rows.map(row => row.id), ['appearance-boolean-alias']);
  assert.deepEqual(value.sources.filter(row => !row.divider).map(row => row.id), ['ALL_LIBRARIES', 'LOCAL_FILE']);
});

test('actual Appearance projection exposes bound numeric carriers and both nested/default-inherit mode entry points', () => {
  const c = context(), input = id => ({ active: true, route: 'node', editable: true, node: c.nodes.get(id) });
  const numeric = c.projector.read(input('appearance-variable-numeric'));
  for (const [property, variableId] of [['opacity', 'appearance-opacity'], ['cornerRadius', 'appearance-radius']]) {
    const field = numeric.fields.find(field => field.target === property);
    assert.equal(field.binding.id, variableId);assert.equal(field.binding.detachable, true);assert.equal(field.editable, false);
  }
  const frame = c.projector.read(input('appearance-variable-layout'));
  assert.equal(frame.applyVariableMode, true);assert.equal(frame.modeRows[0].label, 'Compact');assert.equal(frame.modeRows[0].removable, true);
  const menu = c.projector.menu(input('appearance-variable-layout'), { kind: 'variable-mode', collectionId: APPEARANCE_VARIABLES_COLLECTION, source: 'row' });
  assert.equal(menu.auto.label, 'Auto (Wide)');assert.deepEqual(menu.modes.map(mode => mode.label), ['Compact', 'Wide']);
  const header = c.projector.menu(input('appearance-variable-bound'), { kind: 'variable-mode-main' });
  assert.equal(header.collections[0].name, 'Appearance acceptance');
});

test('fixture Wide and inherit commands execute real captured mixed reflow and move the local sibling by exactly twelve pixels', () => {
  const c = context(), page = c.pages.get(APPEARANCE_VARIABLES_PAGE), state = { localObjects: clone(c.fixture.figmigEditorState.localObjects) };
  const records = createLocalObjectRecordUtils({ state, pageById: c.pages, currentPage: () => page, sanitizeLocalObjectParentId: id => id,
    worldRectForItem: node => node, currentPageBackgroundColor: () => '#FFF', rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }) });
  state.localObjects = state.localObjects.map(records.normalizeLocalObjectRecord);
  const localRecords = createInspectorAppearanceLocalRecord({ projectLocal: records.inspectorNodeForLocalObject, normalizeLocal: records.normalizeLocalObjectRecord });
  const read = (owner, id) => ({ record: owner === 'document' ? c.nodes.get(id) : state.localObjects.find(record => record.id === id), version: 1 });
  const project = (owner, record) => owner === 'document' ? record : localRecords.read(record);
  const env = { state, nodeById: c.nodes, pageById: c.pages, childrenById: childrenOf(c.fixture.nodes), ...records,
    createSceneHierarchyModel, createLiveSceneHierarchyView, sceneNodeKey, computeAutoLayoutReflow,
    explicitAutoLayoutMode, resolveAutoLayoutChildContext, inferLegacyAutoLayoutAlignment, applyTypographyDraftToLocalTextRecord, resizeAffineRecordDimensions,
    currentPage: () => page, localObjectForId: id => read('local', id).record,
    nodeEffectivelyVisible: node => node.visible !== false, layerTreeSceneOrderFromPageRoots: ids => ids,
    cloneNodeRecord: clone, roundMetric: value => Math.round(value * 100) / 100,
    documentRecordsEquivalent: (a, b) => JSON.stringify(a) === JSON.stringify(b) };
  const source = readFileSync(new URL('../apps/viewer_app/viewer-app.js', import.meta.url), 'utf8'), functions = new Map();
  function visit(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'FunctionDeclaration' && node.id) functions.set(node.id.name, source.slice(node.start, node.end));
    for (const value of Object.values(node)) { if (Array.isArray(value)) value.forEach(visit);else if (value && typeof value === 'object') visit(value); }
  }
  visit(parseAst(source));
  for (const name of ['autoLayoutInfo', 'autoLayoutVisibleChildren', 'createAutoLayoutReflowHierarchyModel', 'currentAutoLayoutReflowHierarchyView',
    'autoLayoutPaintGeometry', 'autoLayoutReflowEntriesForDraft', 'localObjectFromInspectorDraft']) env[name] = Function('env', `with(env){return (${functions.get(name)});}`)(env);
  const selected = c.nodes.get('appearance-variable-layout'), entry = { key: `document:${selected.id}`, owner: 'document', sourceId: selected.id, pageId: page.id, record: selected };
  const capture = createInspectorAppearanceCapture({ readTarget: read, projectTarget: project, cloneRecord: (_owner, record) => clone(record),
    readRadii: decodedCornerRadiiValues, getHierarchy: () => env.createAutoLayoutReflowHierarchyModel(page),
    layout: entry => resolveAutoLayoutSpec(project(entry.owner, entry.record)) });
  const captured = capture({ entries: [entry], primary: entry }, { modeReflow: true });assert.ok(captured);
  const plan = createInspectorAppearanceRecordPlan({ readTarget: read, projectTarget: project, localRecords,
    localReflowDraft: env.localObjectFromInspectorDraft, reflow: env.autoLayoutReflowEntriesForDraft });
  const commands = createInspectorAppearanceNativeCommands({ blendModes: [], localRecords,
    modeEntriesWithOverride: variableModeEntriesWithOverride, modeRequiresReflow: variableModeOverrideRequiresAutoLayoutReflow,
    resolveActiveModes: (node, staged) => resolveActiveVariableModes(node, {
      nodeById: { get: id => staged.get(`document:${id}`) || c.nodes.get(id) }, pageById: c.pages,
    }), resolveNodeBindings: (node, modes) => resolveVariableBoundNode(node, modes, { resolveAlias: c.resolver.resolveValue }) });
  for (const modeId of [APPEARANCE_VARIABLES_WIDE, 'INHERIT']) {
    const mutation = commands.record({ kind: 'variable-mode', collectionId: APPEARANCE_VARIABLES_COLLECTION, modeId }, { nodes: [selected] });
    const result = plan(captured, mutation, { isCurrent: () => true, modeReflow: mutation.options.reflowAutoLayout });assert.ok(result);
    assert.equal(result.documentRecords.get(selected.id).width, 360);assert.equal(result.documentRecords.get(selected.id).itemSpacing, 28);
    assert.equal(result.localRecords.get('appearance-variable-layout-local').x, 158);
    assert.equal(read('local', 'appearance-variable-layout-local').record.x, 146, 'planner leaves live fixture unchanged');
  }
});

test('materialized persisted deltas retain binding identity and all unrelated records for full history comparison', () => {
  const c = context(), original = c.nodes.get('appearance-variable-bound'), changed = { ...original, visible: true,
    variableModeBySet: [{ setId: APPEARANCE_VARIABLES_COLLECTION, modeId: APPEARANCE_VARIABLES_COMPACT }] };
  const scene = { localObjects: c.fixture.figmigEditorState.localObjects,
    documentState: { updatedNodes: [compactPersistedNodeRecord(original, changed)], addedNodes: [], removedNodeIds: [] } };
  const records = materializeInspectorAppearanceRecords(c.fixture, scene);
  assert.deepEqual(records.documents.get(original.id), changed);
  assert.equal(appearanceVariableBindingForProperty(records.documents.get(original.id), 'visibility').aliasId, 'appearance-boolean-alias');
  for (const [id, node] of c.nodes) if (id !== original.id) assert.deepEqual(records.documents.get(id), node);
});

test('private URL fences reject remote, credentialed, duplicate, unrelated and document-backed routes', () => {
  assert.equal(inspectorAppearanceVariablesUrl(href).hostname, '127.0.0.1');
  for (const url of [href.replace('127.0.0.1', 'example.com'), href.replace('http:', 'https:'), href.replace('127.0.0.1', 'user:secret@127.0.0.1'),
    href.replace('/design/', '/files/'), href.replace('variables-fixture', 'fixture'), `${href}&audit=1`, `${href}&manifest=/fixture.json`,
    ...['doc', 'branch-id', 'version-id', 'share', 'prototype-flow-session', 'prototype-flow-session-mode'].map(key => `${href}&${key}=test`)])
    assert.throws(() => inspectorAppearanceVariablesUrl(url), url);
});

test('explicit environment and exact deterministic manifest precede every storage-capable browser action', async () => {
  const keys = ['FIGMIG_EDITOR_INSPECTOR_APPEARANCE_VARIABLES', 'FIGMIG_EDITOR_FOCUS_CHECK'], saved = keys.map(key => process.env[key]);
  const page = fixture => ({ url: () => href, request: { get: async () => ({ ok: () => true, json: async () => fixture }) } });
  try {
    keys.forEach(key => delete process.env[key]);
    await assert.rejects(assertInspectorAppearanceVariablesFixture({ url() { assert.fail('guard must run first'); } }), /Enable private/);
    process.env.FIGMIG_EDITOR_INSPECTOR_APPEARANCE_VARIABLES = '1';
    const fixture = createInspectorAppearanceVariablesFixture();
    assert.deepEqual((await assertInspectorAppearanceVariablesFixture(page(fixture))).fixture, fixture);
    for (const altered of [createInspectorAppearanceFixture(), { ...fixture, sourceFile: 'foreign' },
      { ...fixture, variables: fixture.variables.slice(1) }, { ...fixture, nodes: fixture.nodes.slice(1) }])
      await assert.rejects(assertInspectorAppearanceVariablesFixture(page(altered)), /exact private/);
  } finally { keys.forEach((key, index) => { if (saved[index] === undefined) delete process.env[key];else process.env[key] = saved[index]; }); }
});
