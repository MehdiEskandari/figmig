import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAst } from 'rolldown/parseAst';
import { createInspectorLayoutFixture } from './editor-react-inspector-layout-capture.mjs';
import {
  extendInspectorLayoutFixture,
  inspectorLayoutExtendedUrl,
  assertInspectorLayoutExtendedFixture,
  inspectorLayoutExtendedVariableState,
  INSPECTOR_LAYOUT_EXTENDED_MARKER,
  INSPECTOR_LAYOUT_EXTENDED_PAGE,
  INSPECTOR_LAYOUT_EXTENDED_COLLECTION,
} from './editor-react-inspector-layout-extended.mjs';
import { createVariableResolver } from '../apps/viewer_app/data/variable-resolver.js';
import { resolveActiveVariableModes } from '../apps/viewer_app/data/variable-mode-resolution.js';
import { resolveVariableBoundNode } from '../apps/viewer_app/data/variable-consumption.js';
import {
  createVariableDefinition,
  variableDefinitionPersistenceState,
} from '../apps/viewer_app/data/variable-lifecycle.js';
import { createInspectorLayoutPresentation } from '../apps/viewer_app/viewer-app/inspector-layout-presentation.js';
import { computeAutoLayoutReflow, resolveAutoLayoutSpec } from '../apps/viewer_app/viewer-app/auto-layout-reflow-utils.js';

const href = 'http://127.0.0.1:8123/design/?manifest=/inspector-layout-fixture.json&audit=1';
const nodeIndex = fixture => new Map(fixture.nodes.map(node => [node.id, node]));
const pageIndex = fixture => new Map(fixture.pages.map(page => [page.id, page]));
const baseFixture = () => {
  // The runner may append conditionally; this test owns the append operation.
  const previous = process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_EXTENDED;
  delete process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_EXTENDED;
  try { return createInspectorLayoutFixture(); }
  finally {
    if (previous !== undefined) process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_EXTENDED = previous;
  }
};
const fixture = () => extendInspectorLayoutFixture(baseFixture());
const byParent = value => {
  const result = new Map();
  for (const node of value.nodes) result.set(node.parentId, [...result.get(node.parentId) || [], node.id]);
  return result;
};

function variableContext(value) {
  const resolver = createVariableResolver(value), nodes = nodeIndex(value), pages = pageIndex(value);
  const modes = node => resolveActiveVariableModes(node, { nodeById: nodes, pageById: pages });
  const resolved = node => resolveVariableBoundNode(node, modes(node), { resolveAlias: resolver.resolveValue });
  const scalar = (variable, node) => resolver.resolveValue(variable.id, modes(node))?.numberValue;
  return { resolver, nodes, pages, modes, resolved, scalar };
}

test('extension appends deterministically and preserves both original pages, records and portable local state byte-for-byte', () => {
  const base = baseFixture(), original = JSON.stringify(base), extended = extendInspectorLayoutFixture(base);
  assert.equal(JSON.stringify(base), original, 'the shared base object is never mutated');
  assert.deepEqual(extended, extendInspectorLayoutFixture(base));
  assert.equal(JSON.stringify(extended.pages.slice(0, 2)), JSON.stringify(base.pages));
  assert.equal(JSON.stringify(extended.nodes.slice(0, base.nodes.length)), JSON.stringify(base.nodes));
  assert.equal(JSON.stringify(extended.figmigEditorState), JSON.stringify(base.figmigEditorState));
  for (const key of Object.keys(base).filter(key => !['pages', 'nodes', 'meta', 'variables', 'variableCollections'].includes(key))) {
    assert.deepEqual(extended[key], base[key], `${key} remains unchanged`);
  }
  assert.deepEqual(extended.meta, { ...base.meta, inspector_layout_extended: INSPECTOR_LAYOUT_EXTENDED_MARKER });
  assert.equal(extended.pages.length, 3);
  assert.equal(new Set(extended.nodes.map(node => node.id)).size, extended.nodes.length);
});

test('the isolated page has coherent native hierarchy, world/local transforms and page counts', () => {
  const value = fixture(), nodes = nodeIndex(value), page = value.pages.at(-1);
  assert.equal(page.id, INSPECTOR_LAYOUT_EXTENDED_PAGE);
  const newNodes = value.nodes.filter(node => node.pageId === page.id);
  assert.equal(page.nodeCount, newNodes.length);
  assert.deepEqual(page.topLevelIds, newNodes.filter(node => node.parentId === page.id).map(node => node.id));
  for (const node of newNodes) {
    const parent = nodes.get(node.parentId);
    assert.ok(parent || node.parentId === page.id);
    if (parent) assert.equal(parent.pageId, page.id);
    assert.equal(node.x, (parent?.x || 0) + node.localTransform.m02);
    assert.equal(node.y, (parent?.y || 0) + node.localTransform.m12);
    assert.equal(node.absoluteTransform.m02, node.x);
    assert.equal(node.absoluteTransform.m12, node.y);
    assert.equal(node.childCount, newNodes.filter(child => child.parentId === node.id).length);
    assert.equal(node.type, node.kind);
    assert.equal(node.width, node.localWidth);
    assert.equal(node.height, node.localHeight);
  }
});

test('extension rejects unrelated input or a second append instead of altering another fixture', () => {
  const base = baseFixture();
  assert.throws(() => extendInspectorLayoutFixture({ ...base, sourceFile: 'Unrelated document' }));
  assert.throws(() => extendInspectorLayoutFixture({ ...base, meta: {} }));
  assert.throws(() => extendInspectorLayoutFixture(fixture()), /once/);
});

test('actual variable resolver gives page Wide and nearer ancestor Compact values without authoring child overrides', () => {
  const value = fixture(), before = structuredClone(value), context = variableContext(value);
  const wide = context.nodes.get('layout-extended-inherited-wide');
  const compact = context.nodes.get('layout-extended-inherited-compact');
  assert.equal(wide.variableModeBySet, undefined);
  assert.equal(compact.variableModeBySet, undefined);
  assert.equal(context.modes(wide).get(INSPECTOR_LAYOUT_EXTENDED_COLLECTION), 'layout-extended-wide');
  assert.equal(context.modes(compact).get(INSPECTOR_LAYOUT_EXTENDED_COLLECTION), 'layout-extended-compact');
  const resolvedWide = context.resolved(wide), resolvedCompact = context.resolved(compact);
  assert.equal(resolvedWide.width, 360);
  assert.equal(resolvedWide.paddingLeft, 32);
  assert.equal(resolvedWide.paddingRight, 32);
  assert.equal(resolvedWide.itemSpacing, 28);
  assert.equal(resolvedCompact.width, 240);
  for (const [source, resolved, keys] of [[wide, resolvedWide, ['width', 'paddingLeft', 'paddingRight', 'itemSpacing']], [compact, resolvedCompact, ['width']]]) {
    for (const key of keys) assert.equal(source[key], resolved[key], `fixture already materializes inherited ${key}`);
  }
  assert.deepEqual(value, before, 'native mode resolution does not mutate fixtures');
});

test('actual Layout catalog filters scope/type/deleted variables and displays inherited alias values', () => {
  const value = fixture(), context = variableContext(value);
  const variableById = new Map(value.variables.map(variable => [variable.id, variable]));
  const collections = new Map(value.variableCollections.map(collection => [collection.id, collection]));
  const projector = createInspectorLayoutPresentation({
    nodeById: context.nodes, childrenById: byParent(value), variableById,
    variableCollectionById: collections, formatMetric: String,
    variableResolvedType: variable => variable.resolvedType,
    variableDisplayName: variable => variable.name,
    variableLeafName: variable => variable.name.split('/').at(-1),
    variableCollectionName: variable => collections.get(variable.collectionId)?.name || '',
    variableValueLabel: variable => String(context.scalar(variable, context.nodes.get('layout-extended-bind')) ?? ''),
    dimensionVariableValueLabel: (variable, node) => String(context.scalar(variable, node) ?? ''),
    getVariables: () => value.variables, getVariableLibraries: () => [],
  });
  const wide = context.nodes.get('layout-extended-inherited-wide');
  const widths = projector.variables('width', '', 'ALL_LIBRARIES', { node: wide });
  assert.deepEqual(widths.rows.map(row => row.id), ['layout-extended-size', 'layout-extended-width-alias']);
  assert.equal(widths.rows[1].value, '360');
  assert.equal(widths.rows[1].selected, true);
  assert.ok(Object.isFrozen(widths.rows[1]));
  const gap = projector.variables('itemSpacing', '', 'ALL_LIBRARIES', { node: wide });
  assert.deepEqual(gap.rows.map(row => row.id), ['layout-extended-padding', 'layout-extended-gap']);
  assert.deepEqual(gap.rows.map(row => row.value), ['32', '28']);
  const compact = projector.variables('width', 'Width alias', 'ALL_LIBRARIES', { node: context.nodes.get('layout-extended-inherited-compact') });
  assert.equal(compact.rows.length, 1);
  assert.equal(compact.rows[0].value, '240');
  assert.equal(projector.variables('width', 'Text only', 'ALL_LIBRARIES', { node: wide }).rows.length, 0);
});

test('actual Auto Layout solver confirms initial positions and gap, paired padding, Hug and space-between expectations', () => {
  const value = fixture(), before = structuredClone(value), nodes = nodeIndex(value), children = byParent(value);
  const plan = (id, patch = {}) => computeAutoLayoutReflow({
    rootKey: id, rootDraft: { ...nodes.get(id), ...patch },
    getRecord: key => nodes.get(key), getChildKeys: key => children.get(key) || [],
    resolveLayout: resolveAutoLayoutSpec, isVisible: node => node.visible !== false, includeAncestors: false,
  });
  for (const id of ['layout-extended-auto', 'layout-extended-inherited-wide']) {
    const initial = plan(id);
    for (const childId of children.get(id)) {
      const child = initial.drafts.get(childId) || nodes.get(childId);
      for (const property of ['x', 'y', 'width', 'height']) assert.equal(child[property], nodes.get(childId)[property]);
    }
  }
  assert.equal(plan('layout-extended-auto', { itemSpacing: 28 }).drafts.get('layout-extended-auto-b').x, 158);
  assert.equal(plan('layout-extended-auto', { paddingLeft: 32, paddingRight: 32 }).drafts.get('layout-extended-auto-a').x, 62);
  assert.equal(plan('layout-extended-inherited-wide', { paddingLeft: 28, paddingRight: 28 }).drafts.get('layout-extended-wide-a').x, 448);
  assert.equal(plan('layout-extended-auto', { layoutSizingHorizontal: 'HUG' }).drafts.get('layout-extended-auto').width, 236);
  assert.equal(plan('layout-extended-auto', { layoutSizingVertical: 'HUG' }).drafts.get('layout-extended-auto').height, 110);
  const automatic = plan('layout-extended-auto', { primaryAxisAlignItems: 'SPACE_BETWEEN' });
  assert.equal((automatic.drafts.get('layout-extended-auto-a') || nodes.get('layout-extended-auto-a')).x, 50);
  assert.equal(automatic.drafts.get('layout-extended-auto-b').x, 260);
  assert.deepEqual(value, before);
});

async function nativeLayoutReference(value) {
  const { loadNativeLayoutReference } = await import('../apps/viewer_app/inspector/inspector-layout-react-test-support.mjs');
  const { createLayoutSectionRenderer } = await loadNativeLayoutReference();
  const nodes = nodeIndex(value);
  const escapeHtml = value => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
  return createLayoutSectionRenderer({
    state: {}, nodeById: nodes, childrenById: byParent(value), el: {},
    variableById: new Map(value.variables.map(variable => [variable.id, variable])),
    variableCollectionById: new Map(value.variableCollections.map(collection => [collection.id, collection])),
    utils: { formatMetric: String, clamp: (value, min, max) => Math.min(Math.max(value, min), max) },
    escapeHtml, figmaIconMarkup: name => `<svg data-icon="${name}"></svg>`,
    designControlDataAttrs: options => Object.entries(options).filter(([, value]) => value !== undefined)
      .map(([key, value]) => `data-design-${key}="${escapeHtml(value)}"`).join(' '),
    designMenuIsOpen: () => false,
    autoLayoutInfo: node => ['HORIZONTAL', 'VERTICAL', 'GRID'].includes(node?.layoutMode) ? {
      ...node, padding: { left: node.paddingLeft, right: node.paddingRight, top: node.paddingTop, bottom: node.paddingBottom },
      primaryAxisAlign: node.primaryAxisAlignItems, counterAxisAlign: node.counterAxisAlignItems,
    } : null,
    parentNodeForInspector: node => nodes.get(node.parentId),
    effectiveLayoutSizingModeForAxis: (node, axis) => node[axis === 'width' ? 'layoutSizingHorizontal' : 'layoutSizingVertical'] || 'FIXED',
    normalizedLayoutSizingMode: value => value, normalizeAutoLayoutAlign: (value, fallback) => value || fallback,
    isAspectRatioLocked: () => false, designVariableDisplayName: variable => variable.name,
  });
}

test('immutable native markup exposes gap via spacing caret and paired padding only through an existing bound chip', async () => {
  const value = fixture(), nodes = nodeIndex(value), reference = await nativeLayoutReference(value);
  const ordinary = reference.designAutoLayoutSectionMarkup(nodes.get('layout-extended-auto'));
  const gap = ordinary.match(/<label[^>]+data-design-property="itemSpacing"[^>]*>[\s\S]*?<\/label>/)?.[0];
  const padding = ordinary.match(/<label[^>]+data-design-property="horizontal"[^>]*>[\s\S]*?<\/label>/)?.[0];
  assert.ok(gap);assert.ok(padding);
  assert.match(gap, /class="design-layout-persistent-menu-trigger"[^>]+data-design-menu-trigger="layout-spacing"/);
  assert.doesNotMatch(gap, /<button[^>]+aria-haspopup="dialog"/);
  assert.match(padding, /<input[^>]+aria-label="Horizontal padding"/);
  assert.doesNotMatch(padding, /data-design-menu-trigger|aria-haspopup="dialog"/);
  const bound = reference.designAutoLayoutSectionMarkup(nodes.get('layout-extended-inherited-wide'));
  assert.match(bound, /<button[^>]+class="design-layout-bound-variable-trigger"[^>]+data-design-menu-trigger="layout-horizontal-variable"[^>]+aria-haspopup="dialog"/);
  for (const property of ['width', 'horizontal']) {
    assert.match(bound, new RegExp(`<button[^>]+class="design-layout-bound-variable-detach"[^>]+aria-label="Detach variable"[^>]+data-design-property="${property}"[^>]+data-design-value="detach"`));
  }
  const css = readFileSync(new URL('../apps/viewer_app/viewer.css', import.meta.url), 'utf8');
  assert.match(css, /\.design-layout-bound-variable-detach\s*\{[^}]*display:\s*none;/);
  assert.match(css, /\.design-layout-field--bound-variable \.design-input:hover \.design-layout-bound-variable-detach,\s*\.design-layout-field--bound-variable \.design-input:focus-within \.design-layout-bound-variable-detach\s*\{\s*display:\s*inline-flex;/);
});

test('all four existing constraints use real active-layout inputs; native inactive frames expose no such edit route', async () => {
  const value = fixture(), nodes = nodeIndex(value), reference = await nativeLayoutReference(value);
  const node = nodes.get('layout-extended-constraints');
  assert.equal(node.layoutMode, 'HORIZONTAL');
  assert.equal(node.layoutSizingHorizontal, 'FIXED');
  assert.equal(node.layoutSizingVertical, 'FIXED');
  const active = reference.designAutoLayoutSectionMarkup(node);
  for (const [property, label, value] of [
    ['minWidth', 'Min width', 240], ['maxWidth', 'Max width', 480],
    ['minHeight', 'Min height', 100], ['maxHeight', 'Max height', 320],
  ]) {
    assert.match(active, new RegExp(`<input class="design-layout-constraint-input"[^>]+value="${value}"[^>]+aria-label="${label}"[^>]+data-layout-constraint-input="${property}"`));
    assert.doesNotMatch(active, new RegExp(`<[^>]+class="design-field[^\"]*"[^>]+data-design-property="${property}"`), 'generic strong-click numeric helper is not this owner');
  }
  const inactive = reference.designAutoLayoutSectionMarkup({ ...node, layoutMode: 'NONE' });
  assert.doesNotMatch(inactive, /data-layout-constraint-input|design-layout-row--constraints/);
});

test('native container sizing offers Hug through both resizing comboboxes and keeps Auto spacing in the existing gap input', async () => {
  const value = fixture(), node = nodeIndex(value).get('layout-extended-auto'), reference = await nativeLayoutReference(value);
  const packed = reference.designAutoLayoutSectionMarkup(node);
  for (const [axis, label] of [['width', 'Horizontal resizing'], ['height', 'Vertical resizing']]) {
    assert.match(packed, new RegExp(`<button[^>]+role="combobox"[^>]+aria-label="${label}"[^>]+data-design-menu-trigger="layout-${axis}-sizing"`));
    const hug = reference.designLayoutSizingMenuOptions(axis, node).find(option => option.value === 'HUG');
    assert.equal(hug.label, 'Hug contents');
  }
  assert.match(packed, /<input class="design-inline-editor"[^>]+value="16"[^>]+aria-label="Horizontal gap between objects"/);
  const automatic = reference.designAutoLayoutSectionMarkup({ ...node, primaryAxisAlignItems: 'SPACE_BETWEEN' });
  assert.match(automatic, /<input class="design-inline-editor"[^>]+value="Auto"[^>]+aria-label="Horizontal gap between objects"/);
});

test('actual Atomic creation form exposes the Collection/Name/Value/Create/Close controls used by mounted Layout',async()=>{
  const {outputFiles}=await build({stdin:{contents:"import {createElement} from 'react';import {renderToStaticMarkup} from 'react-dom/server';import {BindingCreationForm} from './apps/viewer_app/src/features/variable-binding-creation/components/molecules/BindingCreationForm';export const render=state=>renderToStaticMarkup(createElement(BindingCreationForm,{state,draft(){},toggle(){},choose(){},create(){},close(){}}));",resolveDir:fileURLToPath(new URL('../',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',external:['react','react-dom/server','react/jsx-runtime']});
  const compiled=outputFiles[0].text.replace('from "react"','from '+JSON.stringify(new URL('../node_modules/react/index.js',import.meta.url).href)).replaceAll('from "react/jsx-runtime"','from '+JSON.stringify(new URL('../node_modules/react/jsx-runtime.js',import.meta.url).href)).replace('from "react-dom/server"','from '+JSON.stringify(new URL('../node_modules/react-dom/server.node.js',import.meta.url).href));
  const {render}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
  const state={scope:{available:true,editable:true},view:{position:{left:50,top:50},collections:[{id:INSPECTOR_LAYOUT_EXTENDED_COLLECTION,label:'Layout acceptance'}]},
    collectionId:INSPECTOR_LAYOUT_EXTENDED_COLLECTION,name:'',value:'260',menuOpen:false,activeIndex:0,error:'invalid-name',composing:null};
  const initial=render(state);assert.match(initial,/role="dialog" aria-label="Variable" data-design-menu-popover="variable-binding-create"/);
  assert.match(initial,/role="combobox" aria-label="Collection"/);assert.match(initial,/>Layout acceptance<\/span>/);
  assert.match(initial,/data-variable-binding-create-name="true"/);assert.match(initial,/data-variable-binding-create-value="true"/);
  const initialSubmit=initial.match(/<button[^>]+data-variable-binding-create-submit="true"[^>]*>/)?.[0];assert.match(initialSubmit,/disabled/);
  state.name='Created width';state.value='72';state.error='';const completed=render(state);
  assert.match(completed,/data-variable-binding-create-value="true" value="72"/);
  const submit=completed.match(/<button[^>]+data-variable-binding-create-submit="true"[^>]*>/)?.[0];assert.ok(submit);assert.doesNotMatch(submit,/disabled/);
  assert.match(completed,/aria-label="Close" data-variable-binding-create-close="true"/);
});

test('actual persisted variable overlay materializes new definitions separately from document binding records', () => {
  const value = fixture(), original = structuredClone(value), initial = inspectorLayoutExtendedVariableState(value, null);
  const created = createVariableDefinition(initial, INSPECTOR_LAYOUT_EXTENDED_COLLECTION, {
    id: 'local-variable-created-width-test', name: 'Layout acceptance created width', resolvedType: 'FLOAT', scopes: ['WIDTH_HEIGHT'],
    values: initial.collections.find(collection => collection.id === INSPECTOR_LAYOUT_EXTENDED_COLLECTION).modes
      .map(mode => ({ modeId: mode.id, value: { numberValue: 72 } })),
  });
  assert.equal(created.reason, '');
  const persisted = variableDefinitionPersistenceState(initial, created.state);
  const observed = inspectorLayoutExtendedVariableState(value, { variableState: persisted });
  assert.deepEqual(observed, created.state);
  assert.deepEqual(observed.variables.at(-1).values.map(entry => entry.value.numberValue), [72, 72]);
  assert.deepEqual(inspectorLayoutExtendedVariableState(value, { variableState: variableDefinitionPersistenceState(initial, initial) }), initial);
  assert.deepEqual(value, original, 'metadata observation never authors a node binding or changes imported definitions');
});

test('explicit extended opt-in and loopback scope are required before fetching the manifest', async () => {
  const keys = ['FIGMIG_EDITOR_INSPECTOR_LAYOUT_EXTENDED', 'FIGMIG_EDITOR_INSPECTOR_LAYOUT_CAPTURE', 'FIGMIG_EDITOR_FOCUS_CHECK'];
  const previous = keys.map(key => [key, process.env[key]]);
  try {
    for (const key of keys) delete process.env[key];
    let requests = 0;
    const page = url => ({ url: () => url, request: { get: async () => {
      requests++;return { ok: () => true, json: async () => fixture() };
    } } });
    await assert.rejects(assertInspectorLayoutExtendedFixture(page(href)), /explicitly/);
    process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_EXTENDED = '1';
    await assert.rejects(assertInspectorLayoutExtendedFixture(page(href)), /private/);
    process.env.FIGMIG_EDITOR_FOCUS_CHECK = 'inspector-layout-extended';
    for (const bad of [
      href.replace('127.0.0.1', 'example.test'), href.replace('http:', 'https:'), href.replace('/design/', '/proto/'),
      href.replace('/inspector-layout-fixture.json', '/jobs/private/manifest.json'), href.replace('&audit=1', ''),
      ...['doc', 'branch-id', 'version-id', 'share', 'prototype-flow-session', 'prototype-flow-session-mode'].map(key => `${href}&${key}=private`),
    ]) {
      assert.throws(() => inspectorLayoutExtendedUrl(bad));
      await assert.rejects(assertInspectorLayoutExtendedFixture(page(bad)));
      assert.equal(requests, 0);
    }
    await assertInspectorLayoutExtendedFixture(page(href));assert.equal(requests, 1);
    await assert.rejects(assertInspectorLayoutExtendedFixture({ url: () => href, request: { get: async () => ({ ok: () => true, json: async () => baseFixture() }) } }));
    await assert.rejects(assertInspectorLayoutExtendedFixture({ url: () => href, request: { get: async () => ({ ok: () => false }) } }));
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];else process.env[key] = value;
    }
  }
});
