import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { parseAst } from 'rolldown/parseAst';
import { createInspectorLayoutFixture } from './editor-react-inspector-layout-capture.mjs';
import { extendInspectorLayoutFixture } from './editor-react-inspector-layout-extended.mjs';
import {
  extendInspectorLayoutCapabilitiesFixture, assertInspectorLayoutCapabilitiesFixture,
  collectInspectorLayoutCapabilitiesDiagnostic,
  INSPECTOR_LAYOUT_CAPABILITIES_MARKER, INSPECTOR_LAYOUT_CAPABILITIES_PAGE,
  INSPECTOR_LAYOUT_CAPABILITIES_LOCAL_TEXT,
} from './editor-react-inspector-layout-capabilities.mjs';
import { materializeCanvasResizeFixedSizing } from '../apps/viewer_app/viewer-app/auto-layout-child-utils.js';
import { createLocalObjectUtils } from '../apps/viewer_app/viewer-app/local-object-utils.js';
import { createLocalObjectRecordUtils } from '../apps/viewer_app/viewer-app/local-object-record-utils.js';
import { createNodeTypeUtils } from '../apps/viewer_app/viewer-app/node-type-utils.js';
import { inspectorComponentSetSpacingEntries } from '../apps/viewer_app/viewer-app/inspector-layout-native-commands.js';
import { resizeDocumentBranchRecords } from '../apps/viewer_app/viewer-app/multi-selection-transform-utils.js';
import { createInspectorLayoutRecordCommand } from '../apps/viewer_app/viewer-app/inspector-layout-record-command.js';
import { layoutVariableFieldsForProperty } from '../apps/viewer_app/inspector/layout-variable-binding-utils.js';
import {
  createLayoutTestPresentation, renderLayoutSnapshot, loadNativeLayoutReference,
} from '../apps/viewer_app/inspector/inspector-layout-react-test-support.mjs';

const PAGE = INSPECTOR_LAYOUT_CAPABILITIES_PAGE, LOCAL = INSPECTOR_LAYOUT_CAPABILITIES_LOCAL_TEXT;
const extended = () => extendInspectorLayoutFixture(createInspectorLayoutFixture());
const fixture = () => extendInspectorLayoutCapabilitiesFixture(extended());
const nodesOf = fixture => new Map(fixture.nodes.map(node => [node.id, node]));
const childrenOf = fixture => {
  const children = new Map();
  for (const node of fixture.nodes) children.set(node.parentId, [...children.get(node.parentId) || [], node.id]);
  return children;
};
const round = value => Math.round(value * 1000) / 1000;
const fail = () => { throw new Error('Fixture does not exercise this unrelated native geometry route'); };
const source = readFileSync(new URL('../apps/viewer_app/viewer-app.js', import.meta.url), 'utf8');
const declarations = new Map(), wanted = new Set(['moveNodeRecord', 'transformWithTranslatedOrigin',
  'normalizedNativeToolGeometryNode', 'nodeWithDiscreteTextChoice', 'nodeWithDetachedLayoutNumericValue',
  'inspectorAutoLayoutParentNode', 'nodeWithoutLayoutVariableBindings', 'resizedNodeWithAspectLock']);
function visit(node) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'FunctionDeclaration' && wanted.has(node.id?.name)) declarations.set(node.id.name, source.slice(node.start, node.end));
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(visit);else if (value && typeof value === 'object') visit(value);
  }
}
visit(parseAst(source));
function nativeGeometry(value) {
  const nodeById = nodesOf(value);
  const { localObjectForId, sanitizeLocalObjectParentId } = createLocalObjectUtils({ state: value.figmigEditorState, nodeById });
  const env = { nodeById, localObjectForId, sanitizeLocalObjectParentId, materializeCanvasResizeFixedSizing,
    roundMetric: round, layoutVariableFieldsForProperty,
    isFigmaConnectorNode: () => false, isFigmaNativeLineNode: () => false,
    isNativeToolDocumentNode: () => false, isAspectRatioLocked: () => false,
    currentPage: () => ({ id: PAGE }), resizeAffineRecordDimensions: fail, connectorNodeTranslated: fail };
  for (const name of wanted) {
    assert.ok(declarations.has(name));
    env[name] = Function('env', `with(env){return (${declarations.get(name)});}`)(env);
  }
  return env;
}
function localTools(value) {
  const pages = new Map(value.pages.map(page => [page.id, { ...page, type: 'PAGE' }]));
  return createLocalObjectRecordUtils({ state: { localObjects: value.figmigEditorState.localObjects }, pageById: pages,
    sanitizeLocalObjectParentId: value => value, currentPage: () => pages.get(PAGE), worldRectForItem: item => item,
    currentPageBackgroundColor: () => '#FFFFFF', rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }) });
}
async function nativeRenderer(value) {
  const { createLayoutSectionRenderer } = await loadNativeLayoutReference();
  const nodes = nodesOf(value), children = childrenOf(value);
  const types = createNodeTypeUtils({ nodeById: nodes, childrenById: children, state: {}, hasVectorData: () => false });
  const escapeHtml = value => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
  return createLayoutSectionRenderer({
    state: {}, nodeById: nodes, childrenById: children, el: {}, variableById: new Map(), variableCollectionById: new Map(),
    utils: { formatMetric: String, clamp: (value, min, max) => Math.min(Math.max(value, min), max) },
    escapeHtml, figmaIconMarkup: name => `<svg data-icon="${name}"></svg>`,
    designControlDataAttrs: options => Object.entries(options).filter(([, value]) => value !== undefined)
      .map(([key, value]) => `data-design-${key}="${escapeHtml(value)}"`).join(' '),
    designMenuIsOpen: () => false, autoLayoutInfo: () => null,
    parentNodeForInspector: node => nodes.get(node.parentId),
    effectiveLayoutSizingModeForAxis: () => 'FIXED', normalizedLayoutSizingMode: value => value,
    isAspectRatioLocked: () => false, textAutoResizeLabel: types.textAutoResizeLabel,
  });
}

test('fourth page preserves all three existing pages, document/local records and variables without mutating input', () => {
  const base = extended(), before = JSON.stringify(base), value = extendInspectorLayoutCapabilitiesFixture(base);
  assert.equal(JSON.stringify(base), before);
  assert.deepEqual(value, extendInspectorLayoutCapabilitiesFixture(base));
  assert.deepEqual(value.pages.slice(0, 3), base.pages);
  assert.deepEqual(value.nodes.slice(0, base.nodes.length), base.nodes);
  assert.deepEqual(value.figmigEditorState.localObjects.slice(0, base.figmigEditorState.localObjects.length), base.figmigEditorState.localObjects);
  assert.deepEqual(value.figmigEditorState, { ...base.figmigEditorState, localObjects: value.figmigEditorState.localObjects });
  assert.deepEqual(value.variables, base.variables);assert.deepEqual(value.variableCollections, base.variableCollections);
  assert.deepEqual(value.meta, { ...base.meta, inspector_layout_capabilities: INSPECTOR_LAYOUT_CAPABILITIES_MARKER });
  for (const key of Object.keys(base).filter(key => !['pages', 'nodes', 'meta', 'figmigEditorState'].includes(key))) {
    assert.deepEqual(value[key], base[key]);
  }
  assert.equal(value.pages.length, 4);assert.equal(value.pages.at(-1).id, PAGE);
});

test('new hierarchy has coherent page ownership, local/world coordinates and actual SYMBOL/INSTANCE source identities', () => {
  const value = fixture(), nodes = nodesOf(value), page = value.pages.at(-1);
  const added = value.nodes.filter(node => node.pageId === PAGE);
  assert.equal(new Set(value.nodes.map(node => node.id)).size, value.nodes.length);
  assert.equal(page.nodeCount, added.length);
  assert.deepEqual(page.topLevelIds, added.filter(node => node.parentId === PAGE).map(node => node.id));
  for (const node of added) {
    const parent = nodes.get(node.parentId);assert.ok(parent || node.parentId === PAGE);
    assert.equal(node.x, (parent?.x || 0) + node.localTransform.m02);
    assert.equal(node.y, (parent?.y || 0) + node.localTransform.m12);
    assert.equal(node.absoluteTransform.m02, node.x);assert.equal(node.absoluteTransform.m12, node.y);
    assert.equal(node.childCount, added.filter(child => child.parentId === node.id).length);
  }
  const types = createNodeTypeUtils({ nodeById: nodes, childrenById: childrenOf(value), state: {}, hasVectorData: () => false });
  assert.equal(types.isComponentSetNode(nodes.get('layout-capabilities-set')), true);
  for (const suffix of ['a', 'b', 'c', 'd']) assert.equal(nodes.get(`layout-capabilities-variant-${suffix}`).type, 'SYMBOL');
  assert.equal(nodes.get(nodes.get('layout-capabilities-instance').symbolId).type, 'SYMBOL');
});

test('new local text already matches actual portable native normalization and projects to the local TEXT route', () => {
  const value = fixture(), tools = localTools(value), local = value.figmigEditorState.localObjects.at(-1);
  assert.equal(local.id, LOCAL);assert.equal(local.pageId, PAGE);
  assert.deepEqual(JSON.parse(JSON.stringify(tools.normalizeLocalObjectRecord(local))), local,
    'Ignore only undefined keys that JSON persistence cannot carry');
  const node = tools.inspectorNodeForLocalObject(local);
  assert.equal(node.sourceLocalObjectId, LOCAL);assert.equal(node.type, 'TEXT');
  assert.equal(node.textAutoResize, 'NONE');assert.equal(node.width, 260);assert.equal(node.height, 72);
  assert.equal(node.fontFamily, 'Arial');assert.equal(node.text, 'Local Layout text');
});

test('frozen native markup and actual React projection expose both real component-set spacing fields', async () => {
  const value = fixture(), nodes = nodesOf(value), renderer = await nativeRenderer(value), family = nodes.get('layout-capabilities-set');
  const markup = renderer.designAutoLayoutSectionMarkup(family);
  const snapshot = createLayoutTestPresentation({ nodeById: nodes, childrenById: childrenOf(value) }).read({ node: family, route: 'auto' });
  const react = renderLayoutSnapshot(snapshot);
  for (const [axis, metric] of [['x', 20], ['y', 30]]) {
    assert.match(markup, new RegExp(`<input[^>]+value="${metric}"[^>]+aria-label="List spacing ${axis.toUpperCase()}"`));
    assert.match(markup, new RegExp(`data-design-action="component-set-list-spacing"[^>]+data-design-property="${axis}"`));
    const field = snapshot.fields.find(field => field.target.kind === 'list-spacing' && field.target.axis === axis);
    assert.equal(field.target.owner, 'component-set');assert.equal(field.value, metric);assert.equal(field.editable, true);
    assert.match(react, new RegExp(`aria-label="List spacing ${axis.toUpperCase()}"`));
  }
});

test('actual component spacing planner and native move preserve family/order/metadata and move only the expected row or column', () => {
  const value = fixture(), before = structuredClone(value), nodes = nodesOf(value), native = nativeGeometry(value);
  const children = id => value.nodes.filter(node => node.parentId === id);
  const family = nodes.get('layout-capabilities-set');
  for (const [axis, spacing, suffixes, delta] of [['x', 40, ['b', 'd'], 20], ['y', 45, ['c', 'd'], 15]]) {
    const entries = inspectorComponentSetSpacingEntries(family, axis, spacing,
      { children, clone: structuredClone, move: native.moveNodeRecord, round });
    assert.deepEqual(entries.map(entry => entry.nodeId), suffixes.map(suffix => `layout-capabilities-variant-${suffix}`));
    for (const { nodeId, node } of entries) {
      const original = nodes.get(nodeId);assert.equal(node[axis], original[axis] + delta);
      assert.equal(node[axis === 'x' ? 'y' : 'x'], original[axis === 'x' ? 'y' : 'x']);
      assert.equal(node.width, original.width);assert.equal(node.height, original.height);
      assert.deepEqual(node.variantProps, original.variantProps);assert.deepEqual(node.fills, original.fills);
      assert.equal(node.localTransform[axis === 'x' ? 'm02' : 'm12'], original.localTransform[axis === 'x' ? 'm02' : 'm12'] + delta);
    }
  }
  assert.deepEqual(inspectorComponentSetSpacingEntries(family, 'x', 20,
    { children, clone: structuredClone, move: native.moveNodeRecord, round }), []);
  assert.deepEqual(value, before);
});

test('actual Group branch-resize planner confirms the browser width and descendant geometry expectations', () => {
  const value = fixture(), nodes = nodesOf(value), group = nodes.get('layout-capabilities-group');
  const ids = [group.id, 'layout-capabilities-group-a', 'layout-capabilities-group-b'];
  const source = new Map(ids.map(id => [id, nodes.get(id)])), before = structuredClone([...source]);
  const entries = resizeDocumentBranchRecords(source, group, { ...group, width: 360 }, { minSize: 0.01, roundMetric: round });
  const after = new Map(entries.map(entry => [entry.nodeId, entry.node]));
  assert.equal(after.get(group.id).width, 360);
  assert.equal(after.get('layout-capabilities-group-a').width, 120);
  assert.equal(after.get('layout-capabilities-group-b').x, 590);
  assert.equal(after.get('layout-capabilities-group-b').width, 120);
  for (const id of ids) { assert.equal(after.get(id).y, source.get(id).y);assert.equal(after.get(id).height, source.get(id).height); }
  assert.deepEqual([...source], before);
});

test('Group, decoded component and instance expose native dimension controls through actual inactive Layout projection', async () => {
  const value = fixture(), nodes = nodesOf(value), renderer = await nativeRenderer(value);
  const projector = createLayoutTestPresentation({ nodeById: nodes, childrenById: childrenOf(value) });
  for (const id of ['layout-capabilities-group', 'layout-capabilities-component', 'layout-capabilities-instance']) {
    const node = nodes.get(id), native = renderer.designAutoLayoutSectionMarkup(node);
    assert.match(native, /data-layout-state="inactive"/);
    const snapshot = projector.read({ node, route: 'auto' });assert.equal(snapshot.variant, 'inactive');
    for (const axis of ['width', 'height']) {
      assert.match(native, new RegExp(`data-design-property="${axis}"`));
      const field = snapshot.fields.find(field => field.target.property === axis);
      assert.equal(field.editable, true);assert.equal(field.value, node[axis]);
    }
  }
});

test('local fixed dimensions and resize choices are distinct native commands with the actual three-mode UI contract', async () => {
  const value = fixture(), local = value.figmigEditorState.localObjects.at(-1), node = localTools(value).inspectorNodeForLocalObject(local);
  const renderer = await nativeRenderer(value), markup = renderer.designTextLayoutSectionMarkup(node);
  const snapshot = createLayoutTestPresentation().read({ node, route: 'text' }), react = renderLayoutSnapshot(snapshot);
  const native = nativeGeometry(value), command = createInspectorLayoutRecordCommand({ textChoice: native.nodeWithDiscreteTextChoice });
  for (const [label, mode] of [['Auto width', 'WIDTH_AND_HEIGHT'], ['Auto height', 'HEIGHT'], ['Fixed size', 'NONE']]) {
    assert.match(markup, new RegExp(`aria-label="${label}" role="radio"`));
    assert.match(react, new RegExp(`role="radio" aria-label="${label}"`));
    const choice = command({ kind: 'text-resize', value: label });
    assert.equal(choice.mutate(node).textAutoResize, mode);
    assert.equal(choice.options.kind, 'text');assert.equal(choice.options.reflowAutoLayout, true);
  }
  for (const [axis, number] of [['width', 300], ['height', 96]]) {
    assert.match(markup, new RegExp(`data-design-property="${axis}"`));
    const field = snapshot.fields.find(field => field.target.property === axis);
    assert.equal(field.editable, true);assert.equal(field.variable, null, 'Local text has no document variable-binding service');
    const changed = native.nodeWithDetachedLayoutNumericValue(node, axis, number);
    assert.equal(changed[axis], number);assert.equal(changed.textAutoResize, 'NONE');
    assert.equal(changed[axis === 'width' ? 'height' : 'width'], node[axis === 'width' ? 'height' : 'width']);
  }
});

test('fourth page append and browser guards fail closed for unrelated, repeated, missing-marker and nonprivate requests', async () => {
  const base = extended();
  assert.throws(() => extendInspectorLayoutCapabilitiesFixture({ ...base, sourceFile: 'Other document' }));
  assert.throws(() => extendInspectorLayoutCapabilitiesFixture(createInspectorLayoutFixture()));
  assert.throws(() => extendInspectorLayoutCapabilitiesFixture(fixture()), /once/);
  const keys = ['FIGMIG_EDITOR_INSPECTOR_LAYOUT_CAPABILITIES', 'FIGMIG_EDITOR_INSPECTOR_LAYOUT_EXTENDED', 'FIGMIG_EDITOR_INSPECTOR_LAYOUT_CAPTURE'];
  const saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  const value = fixture();let reads = 0;
  const page = (href, body = value) => ({ url: () => href, request: { get: async () => { reads += 1;return { ok: () => true, json: async () => body }; } } });
  const href = 'http://127.0.0.1:8123/design/?manifest=/inspector-layout-fixture.json&audit=1';
  try {
    keys.forEach(key => { process.env[key] = '1'; });
    assert.equal(await assertInspectorLayoutCapabilitiesFixture(page(href)), value);
    for (const invalid of [href.replace('127.0.0.1', 'example.test'), `${href}&doc=private`, `${href}&branch-id=branch`, `${href}&version-id=version`]) {
      const before = reads;await assert.rejects(assertInspectorLayoutCapabilitiesFixture(page(invalid)));assert.equal(reads, before);
    }
    await assert.rejects(assertInspectorLayoutCapabilitiesFixture(page(href, { ...value, meta: { ...value.meta, inspector_layout_capabilities: undefined } })));
    delete process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_CAPABILITIES;
    const before = reads;await assert.rejects(assertInspectorLayoutCapabilitiesFixture(page(href)));assert.equal(reads, before);
  } finally { for (const key of keys) { if (saved[key] === undefined) delete process.env[key];else process.env[key] = saved[key]; } }
});


test('failure diagnostics include only fourth-page records and bounded field observations', async () => {
  const value = fixture(), before = structuredClone(value), fields = [{ property: 'x', action: 'component-set-list-spacing', value: '30' }];
  let selector = '';
  const evidence = await collectInspectorLayoutCapabilitiesDiagnostic({
    phase: 'layout-capabilities-set-spacing-x',
    records: async () => ({ documents: nodesOf(value), locals: value.figmigEditorState.localObjects,
      // These unrelated values must never be exposed by diagnostic serialization.
      storage: 'not part of this private-page evidence', variables: value.variables }),
    root: { locator: requested => { selector = requested;return { evaluateAll: async () => fields }; } },
  });
  assert.equal(evidence.pageId, PAGE);assert.equal(evidence.phase, 'layout-capabilities-set-spacing-x');
  assert.deepEqual(evidence.documents, value.nodes.filter(record => record.pageId === PAGE));
  assert.deepEqual(evidence.locals, value.figmigEditorState.localObjects.filter(record => record.pageId === PAGE));
  assert.equal(evidence.fields, fields);
  assert.equal(selector, '[data-design-property], [data-inspector-layout-field]');
  assert.deepEqual(Object.keys(evidence).sort(), ['documents', 'fields', 'locals', 'marker', 'pageId', 'phase']);
  assert.ok(!JSON.stringify(evidence).includes('layout-extended-bind'));
  assert.deepEqual(value, before);
});

test('diagnostic read failures stay bounded and do not mask the original capabilities assertion', async () => {
  const evidence = await collectInspectorLayoutCapabilitiesDiagnostic({ phase: 'failed-stage',
    records: async () => { throw new Error('records unavailable'); },
    root: { locator: () => ({ evaluateAll: async () => { throw new Error('inspector unavailable'); } }) },
  });
  assert.deepEqual(evidence, { marker: INSPECTOR_LAYOUT_CAPABILITIES_MARKER, pageId: PAGE, phase: 'failed-stage',
    recordsError: 'records unavailable', fieldsError: 'inspector unavailable' });
});
