import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createInspectorPaintDependencies } from './inspector-paint-dependencies.js';
import { createInspectorPaintTargets, createInspectorPaintStyleSources } from './inspector-paint-targets.js';
import { mergeProviderFillStyleCatalogs } from './provider-fill-style-catalogs.js';
import { createInspectorPaintCapture } from './inspector-paint-capture.js';
import { createInspectorPaintContrast } from './inspector-paint-contrast.js';
import { fontWeightForStyle } from './typography-mutation-utils.js';
import { createLocalObjectRecordUtils } from './local-object-record-utils.js';
import { createSceneHierarchyModel, parseSceneNodeKey } from './scene-hierarchy-model.js';
import { createVariableIdentityMap, createVariableCollectionIdentityMap, createVariableResolver } from '../data/variable-resolver.js';
import { resolveActiveVariableModes } from '../data/variable-mode-resolution.js';
import { paintColorVariableId } from '../data/paint-variable-bindings.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import * as utils from '../core/utils.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const installed = (name, env) => Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(env);
const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));
const paint = (extra = {}) => ({ type: 'SOLID', color: 'rgba(20,40,60,0.5)', opacity: .6, ...extra });
const shape = (id, extra = {}) => ({ id, pageId: 'page', parentId: 'parent', type: 'RECTANGLE', width: 30, height: 40,
  fills: [paint({ colorVariableId: 'legacy' })], strokes: [paint()], effects: [{ type: 'DROP_SHADOW', color: 'rgba(10,20,30,0.2)', radius: 8 }],
  layoutGrids: [{ pattern: 'COLUMNS', sectionCount: 3, color: 'rgba(255,0,0,0.12)' }], ...extra });
function harness() {
  const pages = new Map([['page', { id: 'page', backgroundColor: 'rgba(1,2,3,0.4)', variableModeBySet: [{ setId: 'theme', modeId: 'light' }] }],
    ['library', { id: 'library' }]]);
  const docs = new Map([['node', shape('node')], ['parent', shape('parent', { parentId: 'page', type: 'FRAME', variableModeBySet: [{ setId: 'theme', modeId: 'dark' }], fills: [paint()] })],
    ['master', shape('master', { pageId: 'library', parentId: 'library', variableModeBySet: [{ setId: 'theme', modeId: 'light' }] })]]);
  const locals = new Map([['node', { id: 'node', pageId: 'page', parentId: 'parent', parentOwner: 'document', kind: 'rectangle',
    x: 1, y: 2, width: 30, height: 40, fills: [paint({ colorVariableId: 'legacy' })], strokes: [paint()], effects: [docs.get('node').effects[0]] }]]);
  const variables = [{ id: 'bound', collectionId: 'theme', identityAliases: ['legacy'], resolvedType: 'COLOR',
    valuesByMode: { light: { type: 'VARIABLE_ALIAS', id: 'leaf' }, dark: { type: 'VARIABLE_ALIAS', id: 'leaf' } } },
  { id: 'leaf', collectionId: 'theme', resolvedType: 'COLOR', valuesByMode: {
    light: { type: 'COLOR', color: { r: 1, g: 0, b: 0, a: 1 } }, dark: { type: 'COLOR', color: { r: 0, g: 0, b: 1, a: .5 } } } }];
  const collections = [{ id: 'theme', identityAliases: ['old-theme'], defaultModeId: 'light', modes: [{ id: 'light' }, { id: 'dark' }] }];
  const styles = [{ id: 'style', styleType: 'FILL', fills: [paint()], name: 'Brand' }];
  const versions = new Map();let definitionRevision = 1, primary = { owner: 'document', id: 'node' };
  let selected = [{ owner: 'document', id: 'node' }], catalogReads = 0, primaryReads = 0;
  const context = { scopeKey: 'doc', documentId: 'doc', actorKey: 'actor', pageId: 'page', selectionKey: 'selection', routeKey: 'design',
    generation: 0, permissionEpoch: 0, editorEpoch: 0, available: true, editable: true };
  const state = { drawToolPaints: { pen: paint() }, designPencilStrokePaints: [paint()], styleVariableCreateDialog: null };
  const env = { utils, state, nodeById: docs, pageById: pages, inspectorPositionRecordVersions: versions,
    contextMenuIdentities: new WeakMap(), contextMenuIdentitySequence: 0, localObjectForId: id => locals.get(id),
    FIGMA_LEGACY_PAGE_BACKGROUND: '#F5F5F5', paintColorVariableId,
    styleNodeByRef: new Map([['style-key', styles[0]]]) };
  for (const name of ['contextMenuIdentity', 'readInspectorPositionTarget', 'rgbaParts', 'rgbaFromParts', 'roundMetric',
    'effectTypeValue', 'effectDefaultColorForType', 'normalizeLayoutGuide', 'selectionColorStyleReplacementPaint',
    'gradientStopsForPaint', 'styleRefLookupKey', 'resolveStyleNode', 'currentPageStoredBackgroundColor',
    'normalizeCanvasPageBackgroundColor', 'pageBackgroundSyntheticPaint']) env[name] = installed(name, env);
  const local = createLocalObjectRecordUtils({ state: {}, pageById: pages, currentPage: () => pages.get('page'),
    sanitizeLocalObjectParentId: value => value, worldRectForItem: value => value,
    currentPageBackgroundColor: () => '#ffffff', rgbaParts: env.rgbaParts });
  const auxiliary = (owner, id, record) => `${owner === 'variable' ? definitionRevision : versions.get(`${owner}:${id}`) || 0}:${env.contextMenuIdentity(record)}`;
  const variableMap = () => createVariableIdentityMap(variables), collectionMap = () => createVariableCollectionIdentityMap(collections);
  const readCollection = id => { const record = collectionMap().get(id);return record ? { record, version: `${definitionRevision}:${env.contextMenuIdentity(record)}` } : null; };
  const readPage = id => { const record = pages.get(id);return record ? { record, version: auxiliary('page', id, record) } : null; };
  let reader, dependency;
  const native = { ...env, readSource: (...args) => reader.readSource(...args), readSlot: (...args) => reader.readSlot(...args), readRecord: env.readInspectorPositionTarget,
    readPage, readCollection, readCatalog: () => { catalogReads++;return { variables, collections, styles }; },
    capturePrimary: () => { primaryReads++;return primary; },
    parentTarget(owner, record) {
      if (!record.parentId || record.parentId === record.pageId) return null;
      if (record.pageId !== 'page') return { owner: 'document', id: record.parentId };
      const hierarchy = createSceneHierarchyModel({ pageId: 'page', documentById: docs,
        localObjects: [...locals.values()], rootDocumentIds: ['parent'], documentChildrenByParent: new Map([
          ['parent', [...docs.values()].filter(value => value.pageId === 'page' && value.parentId === 'parent').map(value => value.id)],
        ]) });
      return parseSceneNodeKey(hierarchy.entry(`${owner}:${record.id}`)?.parentKey);
    },
    cloneRecord: (_owner, value) => clone(value), projectLocal: local.inspectorNodeForLocalObject, clamp: utils.clamp,
  };
  dependency = createInspectorPaintDependencies(native);
  const targetPorts = { getState: () => state, readTarget: env.readInspectorPositionTarget,
    readPage: id => pages.get(id), normalizedDrawToolName: () => 'pen',
    selectedInspectorSelectionModel: () => {
      const entries = selected.map(value => ({ owner: value.owner, sourceId: value.id, pageId: 'page', record: env.readInspectorPositionTarget(value.owner, value.id).record }));
      return { entries, primary: entries.find(value => value.owner === primary?.owner && value.sourceId === primary?.id) || entries[0] };
    },
    selectionColorEntry: () => null, selectionColorScopeForEntry: () => null, selectionColorScopeIsCurrent: () => true,
    readStyle: id => styles.find(value => value.id === id), readVariable: id => variableMap().get(id), readAuxiliaryVersion: auxiliary,
    allowMissingSlot: () => false, pencilToolId: 'pencil', dependencies: (...args) => dependency.dependencies(...args) };
  reader = createInspectorPaintTargets(targetPorts);
  function capture(collection = 'fills', index = 0) {
    const request = { collection, index }, result = reader.resolveTarget(request, context);
    return result && { request, context, ...result };
  }
  const project = (snapshot, target = snapshot.request, options = {}) => dependency.projectInput(snapshot, target, { isCurrent: () => true, ...options });
  return { dependency, native, reader, env, local, capture, project, docs, locals, pages, styles, variables, collections,
    versions, state, context, targetPorts, readCollection, readPage, counters: () => ({ catalogReads, primaryReads }),
    setPrimary: value => { primary = value; }, setSelected: value => { selected = value; }, advanceDefinitions: () => { definitionRevision++; } };
}

test('real canonical styles, aliases, collections and mode ancestor sources form a complete guarded closure', () => {
  const h = harness();h.docs.get('node').fillStyleRef = { nodeId: 'style-key' };
  const snapshot = h.capture();assert.ok(snapshot);assert.equal(snapshot.guard(), true);
  assert.deepEqual(snapshot.sources.map(value => `${value.owner}:${value.id}`).sort(),
    ['document:node', 'document:parent', 'page:page', 'style:style', 'variable:bound', 'variable:leaf']);
  assert.equal(snapshot.slots.length, 1);assert.equal(snapshot.slots[0].item, h.docs.get('node').fills[0]);
  assert.equal(snapshot.sources.find(value => value.owner === 'variable' && value.id === 'bound').record, h.variables[0]);
  assert.notEqual(createVariableResolver({ variables: h.variables }).getVariable('bound'), h.variables[0], 'resolver merged copies are not dependency identity');
  const result = h.project(snapshot);assert.ok(result);
  assert.equal(result.resources.activeModes.get('theme'), 'dark');
  assert.equal(result.input.itemOverride.color, result.resources.variableResolver.resolveColor('legacy', result.resources.activeModes));
  assert.equal(result.resources.variableById.get('legacy').id, 'bound');
  assert.equal(h.docs.get('node').fills[0].color, 'rgba(20,40,60,0.5)', 'projection never materializes into source');
});

test('provider libraries and details project only captured canonical definitions and retire on replacement or revision', () => {
  const h = harness(), catalog = mergeProviderFillStyleCatalogs({}).providerFillStyles;
  const providers = [catalog.find(style => style.applicationStatus === 'ready' && style.fills.length === 2),
    catalog.find(style => style.definitionStatus === 'missing-image-resource')];
  for (const style of [...h.styles, ...providers]) h.env.styleNodeByRef.set(style.id, style);
  const stylePorts = createInspectorPaintStyleSources({ localStyleNodes: kind => h.styles.filter(style => style.styleType === kind),
    readProviderStyles: () => providers, resolveStyleNode: h.env.resolveStyleNode,
    readDocumentVersion: id => h.versions.get(`document:${id}`) || 0, identity: h.env.contextMenuIdentity });
  const auxiliary = h.targetPorts.readAuxiliaryVersion;
  h.targetPorts.readStyle = stylePorts.readStyle;
  h.targetPorts.readAuxiliaryVersion = (owner, id, record) => owner === 'style' ? stylePorts.readStyleVersion(id, record) : auxiliary(owner, id, record);
  h.native.readCatalog = () => ({ styles: stylePorts.readCatalogStyles(), variables: h.variables, collections: h.collections });
  h.docs.get('node').fillStyleRef = { assetId: providers[0].id };
  const snapshot = h.capture(), projected = h.project(snapshot);assert.ok(projected);
  assert.equal(snapshot.sources.find(value => value.owner === 'style' && value.id === providers[0].id).record, providers[0]);
  assert.deepEqual(projected.resources.providerFillStyles, providers);
  assert.notEqual(projected.resources.providerFillStyles[0], providers[0], 'native projection has detached definitions');
  assert.equal(projected.resources.providerFillStyleById.get(providers[1].id).applicationStatus, 'preview-only');
  assert.deepEqual(projected.resources.localStyleRecords, h.styles);
  projected.resources.providerFillStyles[0].fills[0].color = '#000000';
  assert.notEqual(providers[0].fills[0].color, '#000000', 'UI/resource projection cannot mutate canonical provider data');
  providers[0].version = 'catalog:next';assert.equal(h.project(snapshot), null);
  const fresh = h.capture();assert.ok(h.project(fresh));
  providers[0] = clone(providers[0]);h.env.styleNodeByRef.set(providers[0].id, providers[0]);
  assert.equal(h.project(fresh), null, 'same-ID same-version replacement retires captured provider refs');
  const current = h.capture();providers.pop();assert.equal(current.guard(), false, 'catalog membership is a captured dependency');
});

test('captured mode and color projection match actual native resolveVariablePaintList and mode resolver', () => {
  const h = harness(), snapshot = h.capture(), result = h.project(snapshot);
  const resolver = createVariableResolver({ variables: h.variables, variableCollections: h.collections });
  const modes = resolveActiveVariableModes(h.docs.get('node'), { nodeById: h.docs, pageById: h.pages });
  const resolve = installed('resolveVariablePaintList', { ...h.env, prototypePlaybackVariableColor: (id, modes) => resolver.resolveColor(id, modes) });
  assert.deepEqual(result.input.node.fills, resolve(h.docs.get('node').fills, modes));
  assert.deepEqual([...result.resources.activeModes], [...modes]);
  result.input.itemOverride.color = 'mutated detached presentation';
  assert.notEqual(h.docs.get('node').fills[0].color, 'mutated detached presentation');
});

test('same-ID mixed document/local owners and local parent mode lineage remain explicit', () => {
  const h = harness();h.locals.set('parent', { id: 'parent', pageId: 'page', kind: 'frame', parentId: 'page', variableModeBySet: [{ setId: 'theme', modeId: 'light' }] });
  h.locals.get('node').parentOwner = 'local';
  h.setSelected([{ owner: 'document', id: 'node' }, { owner: 'local', id: 'node' }]);h.setPrimary({ owner: 'local', id: 'node' });
  const snapshot = h.capture(), result = h.project(snapshot);assert.ok(result);
  assert.equal(snapshot.sources.filter(value => value.id === 'parent').length, 2);
  assert.equal(result.resources.activeModes.get('theme'), 'light');
  assert.equal(result.resources.contrastNode.sourceLocalObjectId, 'node');
  assert.ok(result.input.node.__mixedSelection);assert.equal(result.input.node.fills.length, 1);
  assert.equal(h.counters().primaryReads, 1);
  h.setPrimary({ owner: 'document', id: 'parent' });
  assert.equal(h.project(snapshot).resources.contrastNode.sourceLocalObjectId, 'node', 'read does not rediscover later primary');
});

test('a local mode ancestor retains precedence over its same-ID document ancestor', () => {
  const h = harness();
  h.locals.set('parent', { id: 'parent', pageId: 'page', kind: 'frame', parentId: 'parent', parentOwner: 'document',
    variableModeBySet: [{ setId: 'theme', modeId: 'light' }] });
  h.locals.get('node').parentOwner = 'local';
  h.setSelected([{ owner: 'local', id: 'node' }]);h.setPrimary({ owner: 'local', id: 'node' });
  const snapshot = h.capture();assert.ok(snapshot);
  assert.equal(snapshot.sources.filter(value => value.id === 'parent').length, 2);
  const result = h.project(snapshot);assert.ok(result);
  assert.equal(result.resources.activeModes.get('theme'), 'light');
  assert.equal(result.input.itemOverride.color, 'rgba(255, 0, 0, 1)');
  assert.equal(result.resources.modesForSource({ owner: 'local', id: 'node' }).get('theme'), 'light');
  assert.equal(result.resources.modesForSource({ owner: 'document', id: 'parent' }), null, 'guard-only ancestors are not consumer targets');
  const section = h.project(snapshot, snapshot.request, { sectionOnly: true });
  assert.equal(section.resources.modesForSource({ owner: 'local', id: 'node' }).get('theme'), 'light');
  h.versions.set('document:parent', 1);
  assert.equal(result.resources.modesForSource({ owner: 'local', id: 'node' }), null, 'a stale lineage cannot supply mutation modes');
  assert.equal(h.locals.get('node').fills[0].color, 'rgba(20,40,60,0.5)', 'resolved modes never replace authored input');
});

test('cross-page component source lineage is version-guarded without forged current-page source ownership', () => {
  const h = harness();h.docs.get('node').sourceNodeId = 'master';h.docs.get('node').originInstanceId = 'parent';
  const snapshot = h.capture(), result = h.project(snapshot);assert.ok(result);
  assert.equal(snapshot.sources.some(value => value.id === 'master'), false);
  assert.equal(result.resources.documentById.get('master').pageId, 'library');
  assert.equal(result.resources.activeModes.get('theme'), 'dark', 'placed ancestor wins over component source');
  h.versions.set('document:master', 1);assert.equal(snapshot.guard(), false);assert.equal(h.project(snapshot), null);
});

test('definition collection replacement and membership changes retire, while own paint source revisions do not invalidate the dependency guard', () => {
  for (const mutation of [h => h.advanceDefinitions(), h => h.variables.push({ id: 'new', collectionId: 'theme' }),
    h => { h.collections[0] = clone(h.collections[0]); }, h => { h.pages.get('page').backgroundColor = '#ABC';h.versions.set('page:page', 1); }]) {
    const h = harness(), snapshot = h.capture();assert.ok(snapshot);
    mutation(h);
    if (h.versions.has('page:page')) assert.equal(h.project(snapshot), null, 'captured ordinary page dependency protects backdrop');
    else { assert.equal(snapshot.guard(), false);assert.equal(h.project(snapshot), null); }
  }
  const h = harness(), snapshot = h.capture();
  h.docs.set('node', { ...h.docs.get('node'), fills: [paint({ color: '#ABCDEF' })] });h.versions.set('document:node', 1);
  assert.equal(snapshot.guard(), true, 'ordinary own node write must be acknowledged by capture, not rejected by old guard refs');
  assert.equal(h.project(snapshot), null, 'unacknowledged old snapshot remains unusable');
  const accepted = { ...snapshot, sources: snapshot.sources.map(value => h.reader.readSource(value.owner, value.id, h.context)) };
  accepted.slots = snapshot.slots.map(slot => h.reader.readSlot(accepted.sources.find(value => value.owner === slot.owner && value.id === slot.id), slot));
  assert.equal(h.project(accepted).input.itemOverride.color, '#ABCDEF');
});

test('missing style, alias, collection version or required parent fails capture instead of accepting a partial closure', () => {
  for (const failure of ['style', 'alias', 'alias-cycle', 'parent', 'collection-version']) {
    const h = harness();
    if (failure === 'style') h.docs.get('node').fillStyleRef = { nodeId: 'missing' };
    if (failure === 'alias') h.variables.pop();
    if (failure === 'alias-cycle') h.variables[1].valuesByMode.dark = { type: 'VARIABLE_ALIAS', id: 'bound' };
    if (failure === 'parent') h.docs.delete('parent');
    if (failure === 'collection-version') h.native.readCollection = id => ({ record: h.collections.find(value => value.id === id) });
    assert.equal(h.capture(), null, failure);
  }
});

test('effect, guide and page pseudo paints derive only from captured backing with exact native helpers', () => {
  for (const collection of ['effects', 'layoutGrids', 'pageBackground']) {
    const h = harness(), snapshot = h.capture(collection), result = h.project(snapshot);assert.ok(result, collection);
    if (collection === 'effects') {
      assert.equal(result.input.itemOverride.type, 'SOLID');assert.equal(result.input.itemOverride.opacity, .2);
      assert.equal(snapshot.slots[0].item.type, 'DROP_SHADOW');assert.equal(result.input.node.effects[0].type, 'DROP_SHADOW');
    } else if (collection === 'layoutGrids') {
      assert.deepEqual(result.input.itemOverride, h.env.normalizeLayoutGuide(h.docs.get('node').layoutGrids[0]));
      assert.equal(snapshot.slots[0].item.sectionSize, undefined);
    } else assert.deepEqual(result.input.itemOverride, h.env.pageBackgroundSyntheticPaint(h.pages.get('page')));
  }
});

test('Draw/Pencil/definition draft projection uses captured initialized backing, never normalizing/mutating a live tool on read', () => {
  for (const collection of ['drawColor', 'designPencilStrokes', 'styleVariableDraft']) {
    const h = harness();
    if (collection === 'styleVariableDraft') h.state.styleVariableCreateDialog = { tab: 'style', stylePaintIndex: 1,
      stylePaints: [paint({ color: '#000' }), paint({ color: '#ABC' })], scope: { key: 'draft', selection: { entries: [
        { owner: 'document', sourceId: 'node', pageId: 'page', record: h.docs.get('node') },
      ] } } };
    const before = clone(h.state), snapshot = h.capture(collection);assert.ok(snapshot, collection);
    const result = h.project(snapshot);assert.ok(result, collection);
    assert.deepEqual(h.state, before);
    if (collection === 'drawColor') { assert.equal(result.input.variantOverride.name, 'drawColor');assert.deepEqual(result.input.itemOverride, h.state.drawToolPaints.pen); }
    if (collection === 'designPencilStrokes') {
      assert.deepEqual(result.input.itemOverride, h.state.designPencilStrokePaints[0]);
      assert.deepEqual(result.input.editor, { collection: 'strokes', index: 0 });
      assert.equal(result.input.node.__pencilToolPanel, true);assert.equal(result.input.node.type, 'VECTOR');
      assert.deepEqual(result.input.node.strokes, h.state.designPencilStrokePaints);
      assert.equal(result.input.dataCollection, collection);assert.equal(result.input.dataIndex, 0);
    }
    if (collection === 'styleVariableDraft') assert.equal(result.input.itemOverride.color, '#ABC');
  }
});

test('nested gradient input remains parent-addressed and rejects missing or non-gradient captured stops', () => {
  const h = harness();h.docs.get('node').fills[0] = { type: 'GRADIENT_LINEAR', opacity: .8,
    gradientStops: [{ position: 1, color: 'rgba(0,0,255,0.4)' }, { position: 0, color: '#ff0000' }] };
  const snapshot = h.capture(), result = h.project(snapshot, { collection: 'fills', index: 0, gradientStopIndex: 1 });assert.ok(result);
  assert.deepEqual(result.input.editor, { collection: 'gradientStopColor', index: 0 });
  assert.equal(result.input.itemOverride.opacity, .4);assert.equal(result.input.gradientStopIndex, 1);
  assert.equal(result.input.dataCollection, 'fills');assert.equal(result.input.variantOverride.name, 'gradientStop');
  assert.equal(h.project(snapshot, { collection: 'fills', index: 0, gradientStopIndex: 9 }), null);
  assert.equal(h.docs.get('node').fills[0].gradientStops[0].position, 1, 'native sorting stays detached');
});

test('Selection Colors independently projects captured effective alpha or white style intent without materializing full stacks', () => {
  for (const styled of [false, true]) {
    const h = harness(), record = h.docs.get('node');
    // A second authored paint makes the read-only complete-stack guarantee visible.
    record.fills.push(paint({ color: '#112233', opacity: .25, visible: false, custom: { untouched: 'stack' } }));
    if (styled) record.fillStyleRef = { nodeId: 'style-key' };
    const before = clone({ records: [...h.docs.values()], locals: [...h.locals.values()], pages: [...h.pages.values()],
      styles: h.styles, variables: h.variables, collections: h.collections });
    const usage = { owner: 'document', nodeId: 'node', collection: 'fills', paintIndex: 0, key: 'usage' };
    const entry = { key: 'color', usages: [usage], ...(styled ? { styleId: 'style' } : {}) };
    const scope = { entry, usages: [usage], selection: { entries: [{ owner: 'document', sourceId: 'node', pageId: 'page', record }] } };
    h.targetPorts.selectionColorEntry = () => entry;h.targetPorts.selectionColorScopeForEntry = () => scope;
    const request = { collection: 'selectionColors', index: 0, key: 'color' };
    const resolved = h.reader.resolveTarget(request, h.context);assert.ok(resolved);
    const snapshot = { request, context: h.context, ...resolved };
    const result = h.project(snapshot, request, { selectionStyle: styled });assert.ok(result);
    const expected = styled
      ? { type: 'SOLID', visible: true, color: 'rgba(255,255,255,1)', opacity: 1, blendMode: 'NORMAL' }
      : { type: 'SOLID', color: 'rgba(0, 0, 255, 1)', opacity: .3, colorVariableId: 'legacy' };
    assert.deepEqual(result.input.itemOverride, expected);
    assert.deepEqual(result.input.node.selectionColors, [expected]);
    assert.equal(result.resources.activeModes.get('theme'), 'dark', 'captured ancestor mode owns the alias value');
    assert.deepEqual(result.input.node.__selectionColorStyleRef, styled ? { nodeId: 'style-key' } : undefined);
    assert.equal(h.project(snapshot, request), null, 'explicit initial style discriminator is required');
    assert.deepEqual({ records: [...h.docs.values()], locals: [...h.locals.values()], pages: [...h.pages.values()],
      styles: h.styles, variables: h.variables, collections: h.collections }, before, 'projection never publishes into authored stacks or definitions');
  }
});

test('replaced backing slots, stale target/page and late native projection retirement reject before returning input', () => {
  const h = harness(), snapshot = h.capture();
  h.docs.get('node').fills[0] = clone(h.docs.get('node').fills[0]);
  assert.equal(h.project(snapshot), null, 'slot replacement is independently checked even before a version increments');
  const fresh = h.capture();
  assert.equal(h.project(fresh, { collection: 'strokes', index: 0 }), null);
  assert.equal(h.project({ ...fresh, context: { ...h.context, pageId: 'other' } }), null);
  h.setSelected([{ owner: 'local', id: 'node' }]);h.setPrimary({ owner: 'local', id: 'node' });
  const local = h.capture(), original = h.native.projectLocal;
  h.native.projectLocal = value => { h.advanceDefinitions();return original(value); };
  assert.equal(h.project(local), null);
});

test('real capture closure guard retires after definition epoch ABA and source disappearance, with no selected-target lookup on read', () => {
  const h = harness();let seen;
  const capture = createInspectorPaintCapture({ getContext: () => h.context, resolveTarget: h.reader.resolveTarget,
    readSource: h.reader.readSource, readSlot: h.reader.readSlot, cloneRecord: (_owner, value) => clone(value), canUse: () => true,
    consume: (snapshot, _intent, protocol) => { seen = h.project(snapshot);return protocol.acceptUnchanged(); } });
  const token = capture.capture({ collection: 'fills', index: 0 });assert.ok(token);
  assert.equal(capture.consume(token, { kind: 'read-test' }), true);assert.ok(seen);
  const before = h.counters().primaryReads;assert.equal(before, 1);
  h.advanceDefinitions();h.advanceDefinitions();
  assert.equal(capture.isCurrent(token), false);assert.equal(capture.consume(token, { kind: 'read-test' }), false);
  assert.equal(h.counters().primaryReads, before);
});

test('captured empty Fill section projects its full guarded stack without authorizing a missing picker paint', () => {
  const h = harness();h.docs.get('node').fills = [];
  h.targetPorts.allowMissingSlot = () => true;
  const snapshot = h.capture();assert.ok(snapshot);
  const view = h.project(snapshot, snapshot.request, { sectionOnly: true });
  assert.deepEqual(view.input.node.fills, []);assert.equal(view.input.itemOverride, undefined);
  assert.equal(h.project(snapshot), null, 'Section sentinel is not a writable paint');
  h.docs.set('parent', { ...h.docs.get('parent'), name: 'new parent revision' });
  assert.equal(h.project(snapshot, snapshot.request, { sectionOnly: true }), null);
});

test('actual whole-record collection rebuild retains provider aliases and fresh guarded Fill dependencies', () => {
  const h = harness(), providerCatalog = mergeProviderFillStyleCatalogs({});
  const providers = [providerCatalog.providerFillStyles.find(style => style.applicationStatus === 'ready' && style.fills.length === 2),
    providerCatalog.providerFillStyles.find(style => style.definitionStatus === 'missing-image-resource')];
  const providerFillStyleById = new Map();
  for (const provider of providers) for (const ref of [provider.id, provider.key, `${provider.key}@${provider.version}`]) providerFillStyleById.set(ref, provider);
  const applied = [];
  Object.assign(h.env, { providerFillStyleById, nodes: [...h.docs.values(), ...h.styles], data: { pages: [...h.pages.values()] },
    orderPathCache: new Map(), orderedVisiblePageDocumentNodesCache: new Map(), childrenById: new Map(),
    instancesByMasterId: new Map(), pageNodeIds: new Map(), componentPropDefById: new Map(),
    compareNodeTreeOrder: (left, right) => String(left.id).localeCompare(String(right.id)),
    applyNodeStyleRefs: record => { applied.push(record);if (record.fillStyleRef) assert.ok(h.env.resolveStyleNode(record.fillStyleRef)); },
  });
  const nativeStyles = createInspectorPaintStyleSources({ localStyleNodes: kind => h.env.nodes.filter(style => style.styleType === kind),
    readProviderStyles: () => providers, resolveStyleNode: h.env.resolveStyleNode,
    readDocumentVersion: id => h.versions.get(`document:${id}`) || 0, identity: h.env.contextMenuIdentity });
  const auxiliary = h.targetPorts.readAuxiliaryVersion;
  h.targetPorts.readStyle = nativeStyles.readStyle;
  h.targetPorts.readAuxiliaryVersion = (owner, id, record) => owner === 'style' ? nativeStyles.readStyleVersion(id, record) : auxiliary(owner, id, record);
  h.native.readCatalog = () => ({ styles: nativeStyles.readCatalogStyles(), variables: h.variables, collections: h.collections });
  const body = viewerFunctionSource(source, 'rebuildNodeCollections');
  const preProviderFix = body.replace(/\s*for \(const \[ref, style\] of providerFillStyleById\) \{\s*styleNodeByRef\.set\(ref, style\);\s*\}/, '');
  assert.notEqual(preProviderFix, body, 'Negative control removes only the proven provider reseed');
  Function('env', `with(env){return (${preProviderFix});}`)(h.env)();
  assert.equal(nativeStyles.readCatalogStyles(), null, 'Original native rebuild lost canonical external provider records');
  assert.equal(h.capture(), null, 'Lost provider registry invalidated even an unbound ordinary Fill capture');
  const rebuild = installed('rebuildNodeCollections', h.env);
  function valid() {
    rebuild();
    for (const provider of providers) for (const ref of [provider.id, provider.key, `${provider.key}@${provider.version}`]) {
      assert.equal(h.env.resolveStyleNode({ assetId: ref }), provider, ref);
    }
    assert.deepEqual(nativeStyles.readCatalogStyles(), [...h.env.nodes.filter(node => node.styleType === 'FILL'), ...providers]);
    const captured = h.capture();assert.ok(captured);assert.equal(captured.guard(), true);assert.ok(h.project(captured));
    assert.deepEqual(h.project(captured).resources.providerFillStyles, providers);
    return captured;
  }
  valid();const originalStyle = h.env.nodes.find(record => record.id === 'style');
  const replacement = { ...originalStyle, name: 'Restored document style', fills: [{ type: 'SOLID', color: '#fedcba' }] };
  h.env.nodes = h.env.nodes.map(record => record === originalStyle ? replacement : record);valid();
  assert.equal(h.env.resolveStyleNode({ nodeId: replacement.id }), replacement);
  h.env.nodes = h.env.nodes.filter(record => record !== replacement);valid();
  assert.equal(h.env.resolveStyleNode({ nodeId: replacement.id }), null);
  const overlap = { id: 'document-provider-alias', styleType: 'FILL', key: providers[0].key, version: providers[0].version, fills: [paint()] };
  h.env.nodes.push(overlap);rebuild();
  assert.equal(h.env.resolveStyleNode({ assetId: `${overlap.key}@${overlap.version}` }), overlap,
    'Document definition overlay keeps bootstrap precedence');
  h.env.nodes = h.env.nodes.filter(record => record !== overlap);valid();
  for (let cycle = 0; cycle < 3; cycle++) { h.env.nodes = clone(h.env.nodes);valid(); }
  assert.ok(applied.length > 0);assert.equal(providerFillStyleById.get(providers[0].id), providers[0]);
});

function installCapturedContrast(h) {
  const env = { ...h.env, FIGMA_CANVAS_COLOR: '#E5E5E5', fontWeightForStyle,
    currentPage: () => assert.fail('Captured contrast must not read live currentPage'),
    state: new Proxy({}, { get: () => assert.fail('Captured contrast must not read native UI state') }) };
  for (const name of ['currentPageCanvasColor', 'currentPageBackgroundColor', 'compositeContrastColor',
    'paintDisplayColor', 'readPaintCollection', 'clonePaint', 'paintWithPickerColor']) env[name] = installed(name, env);
  h.native.paintDisplayColor = env.paintDisplayColor;
  const contrast = createInspectorPaintContrast({ ...env, clamp: utils.clamp });
  h.native.contrast = contrast;
  h.contrastEnv = env;
  return contrast;
}

test('captured contrast resource resolves primary and each mixed slot against owner-qualified mode ancestors', () => {
  const h = harness();installCapturedContrast(h);
  h.docs.get('parent').variableModeBySet = [{ setId: 'theme', modeId: 'light' }];
  h.docs.get('parent').fills = [paint({ colorVariableId: 'legacy' })];
  h.locals.set('parent', { id: 'parent', kind: 'frame', pageId: 'page', parentId: 'page',
    x: 0, y: 0, width: 100, height: 100, fills: [paint({ colorVariableId: 'legacy' })],
    variableModeBySet: [{ setId: 'theme', modeId: 'dark' }] });
  h.locals.get('node').parentOwner = 'local';
  h.setSelected([{ owner: 'document', id: 'node' }, { owner: 'local', id: 'node' }]);
  h.setPrimary({ owner: 'local', id: 'node' });
  const before = clone({ docs: [...h.docs], locals: [...h.locals], variables: h.variables });
  const snapshot = h.capture();assert.ok(snapshot);const value = h.project(snapshot);assert.ok(value);
  const documentSlot = snapshot.slots.find(slot => slot.owner === 'document'), localSlot = snapshot.slots.find(slot => slot.owner === 'local');
  const document = value.resources.contrastForSlot(documentSlot), local = value.resources.contrastForSlot(localSlot);
  assert.ok(document);assert.ok(local);assert.notEqual(document.context.background, local.context.background);
  const resolver = value.resources.variableResolver;
  assert.equal(document.displayColor, resolver.resolveColor('legacy', new Map([['theme', 'light']])));
  assert.equal(local.displayColor, resolver.resolveColor('legacy', new Map([['theme', 'dark']])));
  const pageBackground = h.contrastEnv.currentPageBackgroundColor(value.resources.pageById.get('page'));
  assert.equal(document.context.background, h.contrastEnv.compositeContrastColor(document.displayColor, pageBackground, .6));
  assert.equal(local.context.background, h.contrastEnv.compositeContrastColor(local.displayColor, pageBackground, .6));
  assert.equal(value.resources.contrastContext, local.context, 'Captured actual primary owns UI, not first slot');
  assert.ok(Object.isFrozen(local));assert.ok(Object.isFrozen(local.context));
  assert.deepEqual(clone({ docs: [...h.docs], locals: [...h.locals], variables: h.variables }), before);
  assert.equal(value.resources.contrastForSlot({ ...localSlot, index: 99 }), null);
  assert.equal(value.resources.contrastForSlot({ ...localSlot, owner: 'style' }), null);
});

test('captured contrast resources fail closed after ancestor/alias replacement; section projection does no contrast traversal', () => {
  for (const retired of ['ancestor', 'alias']) {
    const h = harness();installCapturedContrast(h);
    const snapshot = h.capture(), value = h.project(snapshot);assert.ok(value.resources.contrastForSlot(snapshot.slots[0]));
    if (retired === 'ancestor') h.docs.set('parent', clone(h.docs.get('parent')));
    else h.variables[1] = { ...h.variables[1] };
    assert.equal(value.resources.contrastForSlot(snapshot.slots[0]), null);
    assert.equal(h.project(snapshot), null);
  }
  const h = harness();installCapturedContrast(h);
  const snapshot = h.capture();
  h.native.contrast = { read: () => assert.fail('Ordinary section-only scalar projection does not need contrast') };
  const section = h.project(snapshot, snapshot.request, { sectionOnly: true });assert.ok(section);
  assert.equal(Object.hasOwn(section.resources, 'contrastContext'), false);
  assert.equal(Object.hasOwn(section.resources, 'contrastForSlot'), false);
});

test('native dependency transfer preserves original owner-qualified selection, foreign guards and exact catalog identities without cloning', () => {
  const h = harness();
  h.docs.get('node').sourceNodeId = 'master';
  h.locals.set('parent', { id: 'parent', kind: 'frame', pageId: 'page', parentId: 'page' });
  h.locals.get('node').parentOwner = 'local';
  h.setSelected([{ owner: 'document', id: 'node' }, { owner: 'local', id: 'node' }]);
  h.setPrimary({ owner: 'local', id: 'node' });
  const snapshot = h.capture();assert.ok(snapshot);
  const reads = h.counters().primaryReads;
  h.native.cloneRecord = () => assert.fail('A transferred native dependency must keep the captured canonical reference');
  h.native.capturePrimary = () => assert.fail('Transfer must not recapture selection');
  h.native.parentTarget = () => assert.fail('Transfer must not rediscover hierarchy');
  h.setSelected([{ owner: 'document', id: 'parent' }]);h.setPrimary({ owner: 'document', id: 'parent' });
  const value = h.dependency.transfer(snapshot, { isCurrent: () => true });assert.ok(value);
  assert.deepEqual(value.targets, [{ owner: 'document', id: 'node' }, { owner: 'local', id: 'node' }]);
  assert.deepEqual(value.primary, { owner: 'local', id: 'node' });
  assert.deepEqual(value.parents.get('["document","node"]'), { owner: 'document', id: 'parent' });
  assert.deepEqual(value.parents.get('["local","node"]'), { owner: 'local', id: 'parent' });
  assert.equal(value.dependencies.find(item => item.kind === 'document' && item.id === 'master').record, h.docs.get('master'));
  assert.equal(value.dependencies.find(item => item.kind === 'page' && item.id === 'library').record, h.pages.get('library'));
  assert.equal(value.catalog.collections[0], value.dependencies.find(item => item.kind === 'collection'));
  assert.equal(value.catalog.collections[0].record, h.collections[0]);
  for (const [name, owner] of [['styles', 'style'], ['variables', 'variable']]) {
    assert.deepEqual(value.catalog[name].map(item => item.id), h[name].map(item => item.id));
    for (const descriptor of value.catalog[name]) {
      const captured = snapshot.sources.find(item => item.owner === owner && item.id === descriptor.id);
      assert.equal(descriptor.record, captured.record);assert.equal(descriptor.version, captured.version);
      assert.equal(descriptor.owner, owner);assert.ok(Object.isFrozen(descriptor));
    }
  }
  assert.ok(Object.isFrozen(value));assert.ok(Object.isFrozen(value.catalog));assert.ok(Object.isFrozen(value.dependencies));
  assert.throws(() => value.targets.push({ owner: 'document', id: 'other' }), TypeError);
  assert.throws(() => { value.primary.id = 'other'; }, TypeError);
  value.parents.clear();
  assert.ok(h.dependency.transfer(snapshot, { isCurrent: () => true }).parents.size > 0,
    'Receiver-owned hierarchy container cannot mutate the original dependency owner');
  assert.equal(h.counters().primaryReads, reads);
});

test('native transfer rejects retired operation, context/request/closure mismatch, missing slots and foreign dependencies', () => {
  for (const failure of ['cold', 'context', 'request', 'source-set', 'source', 'slot', 'foreign', 'collection', 'membership', 'late']) {
    const h = harness();h.docs.get('node').sourceNodeId = 'master';
    let snapshot = h.capture();assert.ok(snapshot);
    let current = () => true;
    if (failure === 'cold') {
      current = () => false;
      h.native.readCatalog = () => assert.fail('Cold transfer cannot traverse a live catalog');
      h.native.readSource = () => assert.fail('Cold transfer cannot read sources');
    }
    if (failure === 'context') snapshot = { ...snapshot, context: { ...snapshot.context, actorKey: 'other' } };
    if (failure === 'request') snapshot = { ...snapshot, request: { collection: 'fills', index: 1 } };
    if (failure === 'source-set') snapshot = { ...snapshot, sources: snapshot.sources.slice(1) };
    if (failure === 'source') h.docs.set('node', clone(h.docs.get('node')));
    if (failure === 'slot') h.docs.get('node').fills[0] = clone(h.docs.get('node').fills[0]);
    if (failure === 'foreign') h.docs.set('master', clone(h.docs.get('master')));
    if (failure === 'collection') h.collections[0] = clone(h.collections[0]);
    if (failure === 'membership') h.variables.push({ id: 'new', resolvedType: 'COLOR' });
    if (failure === 'late') { let reads = 0;current = () => ++reads < 4; }
    assert.equal(h.dependency.transfer(snapshot, { isCurrent: current }), null, failure);
  }
});

test('actual capture acknowledgement transfers the accepted source revision, while retired actor ABA remains rejected', () => {
  const h = harness();let transferred, acceptedSource, beforeSnapshot;
  const capture = createInspectorPaintCapture({ getContext: () => h.context, resolveTarget: h.reader.resolveTarget,
    readSource: h.reader.readSource, readSlot: h.reader.readSlot, cloneRecord: (_owner, value) => clone(value), canUse: () => true,
    consume(snapshot, intent, protocol) {
      if (intent.kind === 'write') {
        beforeSnapshot = snapshot;
        const previous = snapshot.sources.find(value => value.owner === 'document' && value.id === 'node');
        const record = { ...previous.record, fills: [paint({ color: '#123456' })] };
        acceptedSource = { ...previous, record, version: '1:0:0' };
        const slot = h.reader.readSlot(acceptedSource, snapshot.slots[0]);
        if (!protocol.willWrite({ sources: [acceptedSource], slots: [slot] })) return false;
        h.docs.set('node', record);h.versions.set('document:node', 1);
        return protocol.acknowledge();
      }
      transferred = h.dependency.transfer(snapshot, { isCurrent: protocol.isCurrent });
      assert.equal(snapshot.sources.find(value => value.owner === 'document' && value.id === 'node').record, acceptedSource.record);
      return !!transferred && protocol.acceptUnchanged();
    } });
  const token = capture.capture({ collection: 'fills', index: 0 });assert.ok(token);
  assert.equal(capture.consume(token, { kind: 'write' }), true);
  assert.equal(h.dependency.transfer(beforeSnapshot, { isCurrent: () => capture.isCurrent(token) }), null,
    'An old snapshot is not upgraded by reading the new record');
  assert.equal(capture.consume(token, { kind: 'transfer' }), true);assert.ok(transferred);
  h.context.actorKey = 'other';assert.equal(capture.isCurrent(token), false);
  h.context.actorKey = 'actor';
  assert.equal(capture.consume(token, { kind: 'transfer' }), false);
});

function largeCanonicalCatalog() {
  const h = harness();
  const providerRecords = mergeProviderFillStyleCatalogs({}).providerFillStyles;
  assert.equal(providerRecords.length, 776, 'Representative native bundled catalog');
  const counts = { providerElementReads: 0, canonicalStyleReads: 0 };
  const providers = new Proxy(providerRecords, { get(target, key, receiver) {
    if (typeof key === 'string' && /^(0|[1-9]\d*)$/.test(key)) counts.providerElementReads++;
    return Reflect.get(target, key, receiver);
  } });
  for (const record of [...h.styles, ...providerRecords]) h.env.styleNodeByRef.set(record.id, record);
  while (h.variables.length < 200) h.variables.push({ id: `color-${h.variables.length}`, collectionId: 'theme',
    resolvedType: 'COLOR', valuesByMode: { light: { type: 'COLOR', color: { r: .2, g: .4, b: .6, a: 1 } } } });
  const variablesById = createVariableIdentityMap(h.variables);
  // These are the real central lookup shapes: a canonical identity map and one
  // complete provider array, not this small fixture's rebuilding variable map.
  h.targetPorts.readVariable = id => variablesById.get(id);
  const stylePorts = createInspectorPaintStyleSources({ localStyleNodes: kind => h.styles.filter(style => style.styleType === kind),
    readProviderStyles: () => providers,
    resolveStyleNode(ref) { counts.canonicalStyleReads++;return h.env.resolveStyleNode(ref); },
    readDocumentVersion: id => h.versions.get(`document:${id}`) || 0, identity: h.env.contextMenuIdentity });
  const auxiliary = h.targetPorts.readAuxiliaryVersion;
  h.targetPorts.readStyle = stylePorts.readStyle;
  h.targetPorts.readAuxiliaryVersion = (owner, id, record) => owner === 'style' ? stylePorts.readStyleVersion(id, record) : auxiliary(owner, id, record);
  h.native.readCatalog = () => ({ styles: stylePorts.readCatalogStyles(), variables: h.variables, collections: h.collections });
  return { ...h, providers, providerRecords, stylePorts, counts,
    resetCounts() { counts.providerElementReads = 0;counts.canonicalStyleReads = 0; } };
}

test('native catalog enumeration validates 776 providers and 200 variables without per-row provider scans', t => {
  const h = largeCanonicalCatalog();
  const catalog = h.stylePorts.readCatalogStyles();assert.equal(catalog.length, 777);
  t.diagnostic(`catalog operation counts: ${JSON.stringify(h.counts)}`);
  assert.ok(h.counts.providerElementReads <= 10 * h.providers.length,
    `Catalog enumeration must be linear, observed ${h.counts.providerElementReads} provider element reads`);
  h.resetCounts();
  const snapshot = h.capture();assert.ok(snapshot);assert.equal(snapshot.sources.length, 980);
  const result = h.project(snapshot);assert.ok(result);assert.equal(result.resources.variableRecords.length, 200);
  t.diagnostic(`capture and projection operation counts: ${JSON.stringify(h.counts)}`);
  assert.ok(h.counts.providerElementReads <= 100 * h.providers.length,
    `Full capture/projection must not rescan the provider catalog per source, observed ${h.counts.providerElementReads}`);
});

function explicitTargetsFixture(targets = [{ owner: 'document', id: 'node' }]) {
  const h = harness();
  const sibling = shape('sibling', { fills: [paint()] });h.docs.set(sibling.id, sibling);
  const request = { collection: 'strokes', index: 0 }, selected = h.reader.readSource('document', 'node', h.context);
  const sources = [selected, h.reader.readSource('document', 'parent', h.context), h.reader.readSource('document', 'sibling', h.context)];
  const slots = [h.reader.readSlot(selected, { owner: 'document', id: 'node', ...request }, h.context)];
  const extra = h.dependency.dependencies({ request, sources, slots, targets }, h.context);
  const snapshot = extra && { request, context: h.context, slots, guard: extra.guard,
    sources: [...sources, ...extra.sources.map(value => h.reader.readSource(value.owner, value.id, h.context))] };
  return { ...h, sources, slots, request, snapshot };
}

test('explicit selected targets retain complete geometry guards without projecting/binding unselected siblings', () => {
  const targets = [{ owner: 'document', id: 'node' }], h = explicitTargetsFixture(targets);assert.ok(h.snapshot);
  targets[0].id = 'sibling';
  const result = h.project(h.snapshot, h.request, { sectionOnly: true });assert.ok(result);
  assert.equal(result.input.node.id, 'node');assert.notEqual(result.input.node.__mixedSelection, true);
  const transferred = h.dependency.transfer(h.snapshot, { isCurrent: () => true });
  assert.deepEqual(transferred.targets, [{ owner: 'document', id: 'node' }]);
  assert.ok(h.snapshot.sources.some(source => source.id === 'sibling'));
  h.docs.set('sibling', { ...h.docs.get('sibling'), width: 150 });
  assert.equal(h.project(h.snapshot, h.request, { sectionOnly: true }), null, 'unselected geometry remains exact guarded authority');
});

test('explicit target subset rejects unknown, duplicate, non-node, empty and unselected primary/slot descriptors', () => {
  for (const targets of [[], null, [{ owner: 'document', id: 'missing' }], [{ owner: 'style', id: 'style' }],
    [{ owner: 'document', id: 'node' }, { owner: 'document', id: 'node' }], [{ owner: 'document', id: 7 }],
    [{ owner: 'document', id: 'sibling' }]]) assert.equal(explicitTargetsFixture(targets).snapshot, null);
  const h = explicitTargetsFixture();h.docs.delete('sibling');
  assert.equal(h.dependency.dependencies({ request: h.request, sources: h.sources, slots: h.slots,
    targets: [{ owner: 'document', id: 'node' }] }, h.context), null, 'a missing captured source is never merely ignored');
});

function capturedStrokeWeights() {
  const h = harness();
  const bindings = ['TOP', 'RIGHT', 'BOTTOM', 'LEFT'].map(side => ({ field: `BORDER_${side}_WEIGHT`,
    value: { type: 'ALIAS', resolvedType: 'FLOAT', aliasId: 'weight-alias' } }));
  h.variables.push({ id: 'weight', collectionId: 'theme', resolvedType: 'FLOAT', valuesByMode: { light: { numberValue: 3 }, dark: { numberValue: 6 } } },
    { id: 'weight-alias', collectionId: 'theme', resolvedType: 'FLOAT', valuesByMode: {
      light: { type: 'ALIAS', aliasId: 'weight' }, dark: { type: 'ALIAS', aliasId: 'weight' } } });
  Object.assign(h.docs.get('node'), { strokeWeight: 1, strokeTopWeight: 1, strokeRightWeight: 1, strokeBottomWeight: 1,
    strokeLeftWeight: 1, strokeSideMode: 'CUSTOM', variableBindings: bindings });
  const other = shape('other', { parentId: 'page', strokeWeight: 1, variableBindings: structuredClone(bindings) });h.docs.set(other.id, other);
  return h;
}

test('Stroke scalar projection resolves each captured alias mode without changing raw records or borrowing primary modes', () => {
  const h = capturedStrokeWeights(), before = structuredClone([...h.docs]);
  h.setSelected([{ owner: 'document', id: 'node' }, { owner: 'document', id: 'other' }]);
  const snapshot = h.capture('strokes'), result = h.project(snapshot, snapshot.request, { sectionOnly: true });assert.ok(result);
  const entries = result.input.node.__mixedSelectionEntries;
  assert.deepEqual(entries.map(entry => [entry.sourceId, entry.inspectorNode.strokeTopWeight]), [['node', 6], ['other', 3]]);
  assert.deepEqual([...h.docs], before);
  h.setSelected([{ owner: 'document', id: 'node' }]);
  const fill = h.capture('fills'), fillView = h.project(fill, fill.request, { sectionOnly: true });
  assert.equal(fillView.input.node.strokeTopWeight, 1, 'Fill keeps its established paint-only projection');
});

test('Stroke scalar dependencies reject missing and cyclic numeric aliases before a section can authorize writes', () => {
  for (const invalid of ['missing', 'cycle']) {
    const h = capturedStrokeWeights();
    if (invalid === 'missing') h.variables.find(value => value.id === 'weight-alias').valuesByMode.dark.aliasId = 'missing';
    else h.variables.find(value => value.id === 'weight').valuesByMode.dark = { type: 'ALIAS', aliasId: 'weight-alias' };
    assert.equal(h.capture('strokes'), null, invalid);
  }
});
