import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createInspectorPaintTargets, createInspectorPaintStyleSources } from './inspector-paint-targets.js';
import { mergeProviderFillStyleCatalogs } from './provider-fill-style-catalogs.js';
import { createInspectorPaintCapture } from './inspector-paint-capture.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { createLocalObjectRecordUtils } from './local-object-record-utils.js';
import { createSceneHierarchyModel, sceneNodeKey } from './scene-hierarchy-model.js';
import { cloneNodeRecord, documentRecordsEquivalent } from '../core/document-records.js';
import { selectionColorDirectUsages } from './selection-color-edit-utils.js';
import { paintColorVariableId } from '../data/paint-variable-bindings.js';
import { createVariableIdentityMap } from '../data/variable-resolver.js';
import * as utils from '../core/utils.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const installed = (name, env) => Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(env);
const paint = color => ({ type: 'SOLID', color, opacity: 1 });
const id = value => `${value.owner}:${value.id}`;
const slotId = value => `${id(value)}:${value.collection}:${value.index}`;
const req = (collection = 'fills', index = 0, key) => ({ collection, index, ...(key ? { key } : {}) });

function styleSourceHarness() {
  const all = mergeProviderFillStyleCatalogs({}).providerFillStyles;
  const ready = all.find(style => style.applicationStatus === 'ready' && style.fills.length === 2);
  const preview = all.find(style => style.definitionStatus === 'missing-image-resource');
  assert.ok(ready && preview, 'actual ready and preview-only native provider definitions');
  const local = { id: 'local-style', styleType: 'FILL', fills: [paint('#123456')] }, providers = [ready, preview];
  const env = { styleNodeByRef: new Map(), contextMenuIdentities: new WeakMap(), contextMenuIdentitySequence: 0 };
  for (const name of ['styleRefLookupKey', 'resolveStyleNode', 'contextMenuIdentity']) env[name] = installed(name, env);
  const register = record => {
    for (const id of [record.id, record.key, record.key && record.version ? `${record.key}@${record.version}` : ''].filter(Boolean)) env.styleNodeByRef.set(id, record);
  };
  [local, ...providers].forEach(register);
  let revision = 0;
  const native = { localStyleNodes: kind => kind === 'FILL' ? [local] : [], readProviderStyles: () => providers,
    resolveStyleNode: env.resolveStyleNode, readDocumentVersion: () => revision, identity: env.contextMenuIdentity };
  const styles = createInspectorPaintStyleSources(native);
  return { styles, native, env, local, ready, preview, providers, register, bump: () => { revision++; } };
}

test('canonical provider catalog includes ready and inspect-only definitions with actual ref and authored revision', () => {
  const h = styleSourceHarness();
  assert.deepEqual(h.styles.readCatalogStyles(), [h.local, h.ready, h.preview]);
  assert.equal(h.styles.readStyle(h.ready.id), h.ready);
  assert.equal(h.env.resolveStyleNode({ assetId: `${h.ready.key}@${h.ready.version}` }), h.ready);
  const before = h.styles.readStyleVersion(h.ready.id, h.ready), local = h.styles.readStyleVersion(h.local.id, h.local);
  h.bump();assert.equal(h.styles.readStyleVersion(h.ready.id, h.ready), before, 'unrelated node write does not revise static provider definitions');
  assert.notEqual(h.styles.readStyleVersion(h.local.id, h.local), local, 'local definitions use actual document write revision');
  h.ready.version = 'new-provider-definition';
  assert.notEqual(h.styles.readStyleVersion(h.ready.id, h.ready), before, 'authored provider revision is part of capture');
});

test('missing, replaced, ambiguous or unversioned provider definitions fail exact canonical reads', () => {
  const h = styleSourceHarness(), old = h.ready, before = h.styles.readStyleVersion(old.id, old);
  const replacement = structuredClone(old);h.providers[0] = replacement;
  assert.equal(h.styles.readStyle(old.id), null, 'catalog/identity-map disagreement is not a usable definition');
  assert.equal(h.styles.readCatalogStyles(), null);
  h.register(replacement);
  assert.equal(h.styles.readStyleVersion(old.id, old), null);
  assert.notEqual(h.styles.readStyleVersion(old.id, replacement), before, 'same ID and authored version still retire replaced record');
  delete replacement.version;assert.equal(h.styles.readStyle(old.id), null);
  replacement.version = 'catalog:restored';h.providers.push({ ...replacement });
  assert.equal(h.styles.readCatalogStyles(), null, 'duplicate IDs cannot silently select a different provider');
  h.providers.splice(0);assert.equal(h.styles.readStyle(old.id), null);
});

test('provider position hints verify live entries through reorder, duplicates, removal and replacement', () => {
  const h = styleSourceHarness();assert.ok(h.styles.readCatalogStyles());
  const version = h.styles.readStyleVersion(h.ready.id, h.ready);
  h.providers.reverse();
  assert.equal(h.styles.readStyle(h.ready.id), h.ready);
  assert.equal(h.styles.readStyleVersion(h.ready.id, h.ready), version);
  h.providers.push(h.ready);
  assert.equal(h.styles.readStyle(h.ready.id), h.ready, 'same canonical record may occur twice');
  h.providers.splice(h.providers.indexOf(h.ready), 1);
  assert.equal(h.styles.readStyle(h.ready.id), h.ready, 'fallback finds the remaining exact occurrence');
  h.providers.splice(h.providers.indexOf(h.ready), 1);
  assert.equal(h.styles.readStyle(h.ready.id), null);
  h.providers.push(h.ready);assert.equal(h.styles.readStyle(h.ready.id), h.ready);
  const foreign = { ...h.ready };h.providers[h.providers.indexOf(h.ready)] = foreign;
  assert.equal(h.styles.readStyle(h.ready.id), null, 'array replacement cannot use a cached canonical membership');
  h.register(foreign);assert.equal(h.styles.readStyle(h.ready.id), foreign);
  assert.equal(h.styles.readStyleVersion(h.ready.id, h.ready), null);
  assert.notEqual(h.styles.readStyleVersion(foreign.id, foreign), version);
});

test('provider readers use each returned array and retain version checks after successful catalog enumeration', () => {
  const h = styleSourceHarness();assert.ok(h.styles.readCatalogStyles());
  const version = h.styles.readStyleVersion(h.ready.id, h.ready);
  let current = [...h.providers];h.native.readProviderStyles = () => current;
  assert.equal(h.styles.readStyle(h.ready.id), h.ready);
  current = [h.preview];assert.equal(h.styles.readStyle(h.ready.id), null);
  current = [h.ready, h.preview];assert.equal(h.styles.readStyle(h.ready.id), h.ready);
  h.ready.version = 'authoritative:changed';
  assert.notEqual(h.styles.readStyleVersion(h.ready.id, h.ready), version);
  current = null;assert.equal(h.styles.readStyle(h.ready.id), null);assert.equal(h.styles.readCatalogStyles(), null);
});

test('catalog-local membership never hides synchronous canonical, provider or revision replacement', () => {
  for (const mutation of ['canonical', 'provider', 'revision']) {
    const h = styleSourceHarness(), identity = h.native.identity;let changed = false;
    h.native.identity = record => {
      const result = identity(record);
      if (record === h.preview && !changed) {
        changed = true;
        if (mutation === 'canonical') h.register({ ...h.ready });
        else if (mutation === 'provider') h.providers.splice(h.providers.indexOf(h.ready), 1);
        else h.ready.version = 'changed-during-read';
      }
      return result;
    };
    assert.equal(h.styles.readCatalogStyles(), null, mutation);
  }
  const h = styleSourceHarness();assert.ok(h.styles.readCatalogStyles());
  const identity = h.native.identity;
  h.native.identity = record => { if (record === h.ready) h.providers.splice(h.providers.indexOf(record), 1);return identity(record); };
  assert.equal(h.styles.readStyleVersion(h.ready.id, h.ready), null, 'post-identity membership check remains authoritative');
});

function harness() {
  const page = { id: 'page', type: 'PAGE', topLevelIds: ['same', 'other'], backgroundColor: 'rgba(1,2,3,0.5)', backgroundVisible: true };
  const pages = new Map([[page.id, page]]), docs = new Map(['same', 'other'].map(id => [id, { id, pageId: page.id,
    parentId: page.id, type: 'RECTANGLE', x: 10, y: 20, width: 30, height: 40,
    fills: [paint('#ffffff'), paint('#112233')], strokes: [paint('#445566')],
    effects: [{ type: 'DROP_SHADOW', color: 'rgba(1,2,3,0.3)', radius: 8 }],
    layoutGrids: [{ pattern: 'COLUMNS', count: 3, color: 'rgba(255,0,0,0.1)', gutterSize: 9 }],
  }]));
  const state = { pageId: page.id, activeDrawTool: 'pen', localObjects: [], selectedLayerTreeId: 'document:same',
    selectedLayerTreeIds: ['document:same'], drawToolPaints: { pen: paint('#123456'), brush: paint('#abcdef') },
    designPencilStrokePaints: [paint('#987654'), paint('#123123')], styleVariableCreateDialog: null };
  const local = createLocalObjectRecordUtils({ state, pageById: pages, currentPage: () => page,
    sanitizeLocalObjectParentId: value => value || page.id, worldRectForItem: value => value,
    currentPageBackgroundColor: () => '#ffffff', rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }) });
  state.localObjects = [local.normalizeLocalObjectRecord({ id: 'same', pageId: page.id, parentId: page.id, kind: 'rectangle',
    x: 60, y: 20, width: 30, height: 40, fills: [paint('#ffffff'), paint('#112233')], strokes: [paint('#778899')],
    effects: [{ type: 'DROP_SHADOW', color: 'rgba(1,2,3,0.3)', radius: 4 }] })];
  const styles = new Map([['style', { id: 'style', styleType: 'FILL', fills: [paint('#ffffff'), paint('#112233')] }]]);
  const variables = createVariableIdentityMap([{ id: 'variable', identityAliases: ['legacy-variable'], resolvedType: 'COLOR',
    valuesByMode: { light: { color: '#ffffff' } } }]);
  const versions = new Map(), auxiliaryVersions = new Map();
  // Explicit test version port. Production still needs native page/tool/draft
  // mutation epochs; this table is not presented as an existing product owner.
  const auxVersion = (owner, key) => auxiliaryVersions.get(`${owner}:${key}`) ?? 0;
  let selected = ['document:same'], dependencyOverride = null, catalogEpoch = 0;
  const calls = { selection: 0, sources: [], dependencies: 0, mutations: [], renders: [] };
  const env = { state, nodeById: docs, currentPage: () => pages.get(state.pageId), utils,
    paintAuxiliaryRecordVersions: new WeakMap(),
    inspectorPositionRecordVersions: versions, contextMenuIdentities: new WeakMap(), contextMenuIdentitySequence: 0,
    localObjectForId: key => state.localObjects.find(record => record.id === key), documentRecordsEquivalent,
    inspectorNodeForLocalObject: local.inspectorNodeForLocalObject, inspectorNodeForDocumentNode: record => record,
    nodeEffectivelyLocked: record => record.locked === true, localObjectEffectivelyLocked: record => record.locked === true,
    localObjectSelectableForMove: () => true, documentNodeSelectableForMove: () => true,
    localObjectLookupForPage: () => new Map(state.localObjects.map(record => [record.id, record])),
    concreteSingleDocumentSelectionId: () => '', sceneNodeKey, layerTreeLocalId: key => `local:${key}`,
    clipRectFromNode: record => record, displayRectForNode: record => record, normalizedRenderRect: rect => rect,
    sceneDocumentProjectedWorldRect: (_node, rect) => rect, isFigmaNativeLineNode: () => false, worldRectForItem: record => record,
    paintColorVariableId, selectionColorDirectUsages,
    styleNodeByRef: new Map([['style', styles.get('style')]]), providerFillStyleById: new Map(),
    styleRefMatchesNode: (ref, style) => env.resolveStyleNode(ref) === style,
    getSelectionColorsSectionRenderer: () => ({ selectionColorPaintSignature: item => JSON.stringify(item) }),
    viewerSessionAllowsMutation: () => context.editable,
    clonePaint: value => value && JSON.parse(JSON.stringify(value)),
    renderQuickToolbar: () => calls.renders.push('toolbar'), renderDesignFlyouts: () => calls.renders.push('flyout'),
    renderInspector: () => calls.renders.push('inspector'), renderCanvas: () => calls.renders.push('canvas'),
  };
  function hierarchy() {
    return createSceneHierarchyModel({ pageId: page.id, documentById: docs,
      documentChildrenByParent: new Map([[page.id, [...docs.keys()]]]), localObjects: state.localObjects, rootDocumentIds: page.topLevelIds });
  }
  env.buildLayerTreeForPage = () => ({ sceneHierarchy: hierarchy(), byId: new Map(selected.map(key => [key, {}])) });
  env.selectedMixedSceneEntries = () => selected.map(key => {
    const entry = hierarchy().entry(key);
    return { kind: entry.owner === 'local' ? 'local' : 'document', targetId: entry.id, treeId: key, pageId: page.id };
  });
  for (const name of ['contextMenuIdentity', 'readInspectorPositionTarget', 'selectedInspectorSelectionModel',
    'selectionColorSelectionKey', 'selectionColorScopeForEntry', 'selectionColorScopeIsCurrent',
    'styleVariableCreateScope', 'styleVariableCreateSourceNode', 'styleRefLookupKey', 'resolveStyleNode',
    'selectionColorStyleForEntry', 'normalizedDrawToolName', 'ensureDrawToolPaintStore', 'designPencilToolPaints',
    'ensureDesignPencilToolPaints', 'updateDesignPencilToolPaint', 'colorPickerCollectionIsSupported', 'colorPickerCollectionPaint', 'readPaintCollection',
    'activeDrawPaint', 'patchPaintAuxiliaryRecord', 'updatePaintCollection']) env[name] = installed(name, env);
  const palette = new Map();
  const context = { pageId: page.id, documentId: '', scopeKey: 'private-manifest', actorKey: '', selectionKey: 'initial',
    routeKey: 'design', generation: 0, permissionEpoch: 0, editorEpoch: 0, available: true, editable: true };
  function entry() {
    const value = { key: 'white', paintSignature: JSON.stringify(paint('#ffffff')),
      usages: selected.map(key => { const h = hierarchy().entry(key);return { owner: h.owner, nodeId: h.id, collection: 'fills', paintIndex: 0 }; }) };
    palette.set(value.key, value);return value;
  }
  entry();
  const ports = {
    getState: () => state,
    selectedInspectorSelectionModel: () => { calls.selection++;return env.selectedInspectorSelectionModel(); },
    readTarget: (owner, key) => { calls.sources.push(`${owner}:${key}`);return env.readInspectorPositionTarget(owner, key); },
    readPage: key => pages.get(key), readStyle: key => styles.get(key), readVariable: key => variables.get(key),
    normalizedDrawToolName: env.normalizedDrawToolName,
    selectionColorEntry: key => palette.get(key), selectionColorScopeForEntry: env.selectionColorScopeForEntry,
    selectionColorScopeIsCurrent: env.selectionColorScopeIsCurrent, pencilToolId: '__design-pencil-tool__',
    readAuxiliaryVersion: auxVersion,
    allowMissingSlot: request => request.key === 'native-apply-styles',
    dependencies(input, scope) {
      calls.dependencies++;
      if (dependencyOverride) return dependencyOverride(input, scope);
      // Current native identity resolvers execute here; a definition epoch is
      // an explicit fixture fence for aliases/modes beyond the direct sources.
      const dependencies = new Map(), epoch = catalogEpoch;
      for (const source of input.sources) for (const field of ['fillStyleRef', 'strokeStyleRef', 'effectStyleRef', 'gridStyleRef']) {
        const style = env.resolveStyleNode(source.record[field]);
        if (style) dependencies.set(`style:${style.id}`, { owner: 'style', id: style.id, record: style });
      }
      for (const slot of input.slots) {
        const variable = variables.get(paintColorVariableId(slot.item));
        if (variable) dependencies.set(`variable:${variable.id}`, { owner: 'variable', id: variable.id, record: variable });
      }
      return { sources: [...dependencies.values()], guard: () => catalogEpoch === epoch };
    },
  };
  const targets = createInspectorPaintTargets(ports);
  const capture = createInspectorPaintCapture({ ...targets, getContext: () => context,
    cloneRecord: (_owner, record) => cloneNodeRecord(record), canUse: () => true,
    consume: (_snapshot, _intent, protocol) => protocol.acceptUnchanged() });
  return { page, pages, docs, state, local, styles, variables, versions, auxiliaryVersions, env, context, ports, targets, capture, calls, palette,
    select(keys) { selected = keys;state.selectedLayerTreeId = keys.at(-1);state.selectedLayerTreeIds = [...keys];context.selectionKey = env.selectionColorSelectionKey();context.generation++;entry(); },
    draft(tab = 'variable') {
      const scope = env.styleVariableCreateScope('fills', 0);
      state.styleVariableCreateDialog = { scope, tab, collection: 'fills', stylePaints: [paint('#abcabc'), paint('#123123')],
        stylePaintIndex: 1, draftPaint: paint('#defdef'), sourceColor: '#defdef' };
      return state.styleVariableCreateDialog;
    },
    dependencies(fn) { dependencyOverride = fn; },
    bumpCatalog() { catalogEpoch++; },
  };
}

test('mixed Fill/Stroke/Effects targets execute actual selection model and capture raw owner-qualified slots', () => {
  for (const collection of ['fills', 'strokes', 'effects']) {
    const h = harness();h.select(['document:same', 'local:same']);
    const result = h.targets.resolveTarget(req(collection), h.context);
    assert.deepEqual(result.sources.map(id), ['document:same', 'local:same']);
    assert.deepEqual(result.slots.map(slotId), [`document:same:${collection}:0`, `local:same:${collection}:0`]);
    assert.strictEqual(result.slots[1].item, h.state.localObjects[0][collection][0]);
    assert.notStrictEqual(result.slots[1].item, h.local.inspectorNodeForLocalObject(h.state.localObjects[0])[collection][0]);
    const reads = h.calls.selection;
    result.sources.forEach(source => h.targets.readSource(source.owner, source.id, h.context));
    result.slots.forEach(slot => h.targets.readSlot(result.sources.find(source => id(source) === id(slot)), slot));
    assert.equal(h.calls.selection, reads, 'Completion readers never rediscover selection');
    assert.equal(result.sources.length, 2, 'Unselected document records and descendants are not captured');
  }
});

test('page, Draw, Pencil, guide and nested draft identities are their actual stored owners', () => {
  const h = harness(), draft = h.draft('style');
  const cases = [
    [req('pageBackground'), h.page, h.page.backgroundColor],
    [req('drawColor'), h.state.drawToolPaints.pen, h.state.drawToolPaints.pen],
    [req('designPencilStrokes', 1), h.state.designPencilStrokePaints, h.state.designPencilStrokePaints[1]],
    [req('layoutGrids'), h.docs.get('same'), h.docs.get('same').layoutGrids[0]],
    [req('styleVariableDraft'), draft, draft.stylePaints[1]],
  ];
  for (const [request, record, item] of cases) {
    const result = h.targets.resolveTarget(request, h.context);assert.ok(result, request.collection);
    const slot = result.slots[0], owner = result.sources.find(source => id(source) === id(slot));
    assert.strictEqual(owner.record, record);assert.strictEqual(slot.item, item);
    assert.ok(h.capture.capture(request));
  }
  assert.deepEqual(h.calls.renders, [], 'Resolving backing storage never invokes a materializing/display owner');
});

test('guide and effect slots keep complete native records rather than pseudo SOLID paint identity', () => {
  const h = harness();
  const effect = h.targets.resolveTarget(req('effects'), h.context).slots[0].item;
  const guide = h.targets.resolveTarget(req('layoutGrids'), h.context).slots[0].item;
  assert.deepEqual(effect, { type: 'DROP_SHADOW', color: 'rgba(1,2,3,0.3)', radius: 8 });
  assert.deepEqual(guide, h.docs.get('same').layoutGrids[0]);assert.equal(guide.pattern, 'COLUMNS');
  h.select(['local:same']);assert.equal(h.targets.resolveTarget(req('layoutGrids'), h.context), null);
  h.select(['document:same', 'document:other']);
  const mixed = h.targets.resolveTarget(req('layoutGrids'), h.context);
  assert.equal(mixed.slots.length, 2);
  assert.deepEqual(mixed.slots.map(slot => [slot.owner, slot.id]), [['document', 'same'], ['document', 'other']]);
  for (const slot of mixed.slots) assert.equal(slot.item, h.docs.get(slot.id).layoutGrids[0]);
  h.state.localObjects[0].layoutGrids = structuredClone(h.docs.get('same').layoutGrids);
  h.select(['document:same', 'local:same']);
  const cohort = h.targets.resolveTarget(req('layoutGrids'), h.context);
  assert.equal(cohort.slots.length, 2);
  assert.deepEqual(cohort.slots.map(slot => slot.owner), ['document', 'local']);
  assert.equal(cohort.slots[1].item, h.state.localObjects[0].layoutGrids[0]);
});

test('Selection Colors uses exact native usages, retains same-ID owners and rejects virtual/incomplete/changed usages', () => {
  const h = harness();h.select(['document:same', 'local:same']);
  const result = h.targets.resolveTarget(req('selectionColors', 0, 'white'), h.context);
  assert.equal(result.selectionStyle,false);
  assert.deepEqual(result.sources.map(id), ['document:same', 'local:same']);
  assert.deepEqual(result.slots.map(slotId), ['document:same:fills:0', 'local:same:fills:0']);
  for (const property of ['virtual', 'incompleteScope']) {
    const old = structuredClone(h.palette.get('white'));
    if (property === 'virtual') h.palette.get('white').usages[0].virtual = true;
    else h.palette.get('white').incompleteScope = true;
    assert.equal(h.targets.resolveTarget(req('selectionColors', 0, 'white'), h.context), null);h.palette.set('white', old);
  }
  h.docs.get('same').fills[0] = paint('#000000');
  assert.equal(h.targets.resolveTarget(req('selectionColors', 0, 'white'), h.context), null);
});

test('Selection Colors styled replacement captures the whole consumed stack and its canonical style dependency', () => {
  const h = harness();h.docs.get('same').fillStyleRef = { nodeId: 'style' };
  const entry = h.palette.get('white');Object.assign(entry, { styleId: 'style', styleRef: { nodeId: 'style' } });
  const result = h.targets.resolveTarget(req('selectionColors', 0, 'white'), h.context);
  assert.equal(result.selectionStyle,true);
  assert.deepEqual(result.sources.map(id), ['document:same', 'style:style']);
  assert.deepEqual(result.slots.map(slotId), ['document:same:fills:0', 'document:same:fills:1']);
  const token = h.capture.capture(req('selectionColors', 0, 'white'));
  h.styles.set('style', { ...h.styles.get('style'), name: 'replacement' });
  assert.equal(h.capture.isCurrent(token), false);
});

test('dependency ports resolve native style and published variable aliases but never use resolver clones as source records', () => {
  const h = harness();h.docs.get('same').fillStyleRef = { nodeId: 'style' };
  h.docs.get('same').fills[0].colorVariableId = 'legacy-variable';
  const result = h.targets.resolveTarget(req(), h.context);
  assert.deepEqual(result.sources.map(id), ['document:same', 'style:style', 'variable:variable']);
  assert.strictEqual(result.sources[2].record, h.variables.get('legacy-variable'));
  const token = h.capture.capture(req());h.bumpCatalog();assert.equal(h.capture.isCurrent(token), false,
    'The injected real definition epoch also retires aliases/mode dependencies beyond the direct paint');
  h.dependencies(() => ({ sources: [{ owner: 'style', id: 'style', record: structuredClone(h.styles.get('style')) }] }));
  assert.equal(h.targets.resolveTarget(req(), h.context), null);
});

test('draft scopes retain all concrete consumers and use refreshed native scope keys after prior own replacement', () => {
  const h = harness();h.select(['document:same', 'local:same']);const draft = h.draft();
  const old = h.docs.get('same'), next = { ...old, name: 'own changed name' };h.docs.set('same', next);
  draft.scope.expected.set('document:same', JSON.stringify(next));
  const result = h.targets.resolveTarget(req('styleVariableDraft'), h.context);
  assert.deepEqual(result.sources.map(id), ['document:same', 'local:same', `draft:${draft.scope.key}`]);
  assert.strictEqual(result.sources[0].record, next);assert.strictEqual(draft.scope.selection.entries[0].record, old);
  const token = h.capture.capture(req('styleVariableDraft'));h.docs.set('same', { ...next, foreign: true });
  assert.equal(h.capture.isCurrent(token), false);
});

test('native nested paint index, tab and Draw tool changes retire a lease, while draft query changes do not', () => {
  for (const action of ['index', 'tab', 'replace']) {
    const h = harness(), draft = h.draft('style'), token = h.capture.capture(req('styleVariableDraft'));
    draft.aliasSearch = 'unchanged backing target';assert.equal(h.capture.isCurrent(token), true);
    if (action === 'index') draft.stylePaintIndex = 0;
    if (action === 'tab') draft.tab = 'variable';
    if (action === 'replace') h.state.styleVariableCreateDialog = { ...draft };
    assert.equal(h.capture.isCurrent(token), false);
  }
  const h = harness(), token = h.capture.capture(req('drawColor'));h.state.activeDrawTool = 'brush';
  assert.equal(h.capture.isCurrent(token), false);
});

test('missing-slot policy is explicit Libraries index zero only; unauthored page color keeps its real page owner', () => {
  const h = harness();h.docs.get('same').fills = [];
  assert.equal(h.targets.resolveTarget(req(), h.context), null);
  const result = h.targets.resolveTarget(req('fills', 0, 'native-apply-styles'), h.context);
  assert.equal(result.slots[0].exists, false);assert.equal(result.slots[0].item, null);
  assert.equal(h.targets.resolveTarget(req('fills', 1, 'native-apply-styles'), h.context), null);
  h.docs.get('same').effects = [];assert.equal(h.targets.resolveTarget(req('effects', 0, 'native-apply-styles'), h.context), null);
  delete h.page.backgroundColor;
  const page = h.targets.resolveTarget(req('pageBackground'), h.context);
  assert.strictEqual(page.sources[0].record, h.page);assert.equal(page.slots[0].exists, false);
});

test('uninitialized tools and missing auxiliary mutation versions fail closed without read-time normalization', () => {
  const h = harness();h.state.drawToolPaints.pen = null;h.state.designPencilStrokePaints = [];
  assert.equal(h.targets.resolveTarget(req('drawColor'), h.context), null);
  assert.equal(h.targets.resolveTarget(req('designPencilStrokes'), h.context), null);
  h.ports.readAuxiliaryVersion = () => undefined;
  assert.equal(h.targets.resolveTarget(req('pageBackground'), h.context), null);
  assert.deepEqual(h.calls.renders, []);assert.equal(h.state.drawToolPaints.pen, null);
});

test('projected/duplicate/foreign entries, incomplete dependencies and dependency-time source changes reject the entire capture', () => {
  for (const kind of ['projected', 'duplicate', 'foreign', 'missing-record']) {
    const h = harness(), original = h.ports.selectedInspectorSelectionModel;
    h.ports.selectedInspectorSelectionModel = () => {
      const selection = original();
      if (kind === 'projected') selection.entries[0] = { ...selection.entries[0], record: { ...selection.entries[0].record } };
      if (kind === 'duplicate') selection.entries.push(selection.entries[0]);
      if (kind === 'foreign') selection.entries[0] = { ...selection.entries[0], pageId: 'other' };
      if (kind === 'missing-record') selection.entries[0] = { ...selection.entries[0], record: undefined };
      return selection;
    };
    assert.equal(h.targets.resolveTarget(req(), h.context), null, kind);
  }
  const h = harness();h.dependencies(() => null);assert.equal(h.targets.resolveTarget(req(), h.context), null);
  h.dependencies(() => { h.docs.set('same', { ...h.docs.get('same') });return { sources: [] }; });
  assert.equal(h.targets.resolveTarget(req(), h.context), null);
});

test('actual activeDrawPaint now preserves equivalent backing identity while retaining a detached return and real normalization', () => {
  const h = harness(), token = h.capture.capture(req('drawColor')), before = h.state.drawToolPaints.pen;
  h.env.normalizeDrawPaintForTool = value => structuredClone(value);
  h.env.mirrorActiveDrawPaint = value => { h.state.drawPaint = structuredClone(value); };
  const projected = h.env.activeDrawPaint();
  assert.notStrictEqual(projected, before);assert.strictEqual(h.state.drawToolPaints.pen, before);
  assert.deepEqual(projected, before);assert.equal(h.capture.isCurrent(token), true);
  projected.color = '#broken';assert.equal(before.color, '#123456');
  h.env.normalizeDrawPaintForTool = value => ({ ...value, opacity: 0.5 });
  h.env.activeDrawPaint();assert.equal(h.capture.isCurrent(token), false,
    'A real normalization is still a backing change; resolver itself must not invoke it');
});

test('actual page picker mutates in place and publishes before return: an authoritative revision must advance before publication', () => {
  const h = harness(), token = h.capture.capture(req('pageBackground')), oldPage = h.page;
  Object.assign(h.env, { selectedNode: () => h.docs.get('same'), pageBackgroundMutationHistorySnapshot: null,
    localHistory: { undo: [] }, data: { pages: [h.page] }, currentPageStoredBackgroundColor: page => page.backgroundColor,
    pageBackgroundSyntheticPaint: page => ({ type: 'SOLID', color: page.backgroundColor, opacity: 1 }),
    rgbaParts: () => ({ r: 8, g: 9, b: 10, a: 1 }), rgbaFromParts: ({ r, g, b, a }) => `rgba(${r},${g},${b},${a})`,
    pushPageBackgroundHistorySnapshot: () => ({ pageId: h.page.id }), mirrorPageMutationToRealtime: () => h.calls.mutations.push('realtime'),
    persistLocalScene: () => h.calls.mutations.push('persist'), syncCanvasColorVariable: () => h.calls.mutations.push('canvas-color'),
    publishInspectorPage: () => h.calls.renders.push('page') });
  h.env.updatePaintCollection('pageBackground', 0, paint => ({ ...paint, opacity: 0.6 }));
  assert.strictEqual(h.pages.get('page'), oldPage);assert.equal(h.page.backgroundColor, 'rgba(8,9,10,0.6)');
  assert.deepEqual(h.calls.mutations, ['realtime', 'persist', 'canvas-color']);assert.deepEqual(h.calls.renders, ['page', 'inspector']);
  assert.equal(h.capture.isCurrent(token), false, 'Changed scalar slot detects this mutation even without identity replacement');
  const second = h.capture.capture(req('pageBackground'));
  h.page.backgroundVisible = false;
  assert.equal(h.capture.isCurrent(second), true, 'This deliberately proves the old in-place non-slot field gap');
  h.auxiliaryVersions.set('page:page', 1);assert.equal(h.capture.isCurrent(second), false,
    'Required native revision closes the gap; no invented resolver counter');
});

test('actual Pencil writer replaces backing array before its first publication; raw target readers follow exact replacement', () => {
  const h = harness(), token = h.capture.capture(req('designPencilStrokes')), before = h.state.designPencilStrokePaints;
  let recordAtFirstPublication;
  h.env.renderInspector = () => { recordAtFirstPublication = h.state.designPencilStrokePaints;h.calls.renders.push('inspector'); };
  const result = h.env.updateDesignPencilToolPaint(0, value => ({ ...value, color: '#010101' }));
  assert.notStrictEqual(recordAtFirstPublication, before);assert.strictEqual(result, recordAtFirstPublication[0]);
  assert.deepEqual(recordAtFirstPublication[1], before[1]);assert.equal(h.capture.isCurrent(token), false);
  const next = h.targets.resolveTarget(req('designPencilStrokes'), h.context);
  assert.strictEqual(next.sources[0].record, recordAtFirstPublication);
});

test('actual nested draft picker mutates the same owner before flyout publication and consumers remain untouched', () => {
  const h = harness(), draft = h.draft('style'), before = JSON.stringify([...h.docs, h.state.localObjects]);
  const token = h.capture.capture(req('styleVariableDraft')), oldPaint = draft.stylePaints[1];
  h.env.selectedNode = () => h.docs.get('same');
  let observed;
  h.env.renderDesignFlyouts = () => { observed = { draft: h.state.styleVariableCreateDialog, paint: draft.stylePaints[1] }; };
  const result = h.env.updatePaintCollection('styleVariableDraft', 0, paint => ({ ...paint, opacity: 0.2 }));
  assert.strictEqual(observed.draft, draft);assert.notStrictEqual(observed.paint, oldPaint);assert.deepEqual(observed.paint, result);
  assert.equal(h.capture.isCurrent(token), false);assert.equal(JSON.stringify([...h.docs, h.state.localObjects]), before);
  const next = h.capture.capture(req('styleVariableDraft'));
  draft.stylePaints[1].opacity = 0.8;
  assert.equal(h.capture.isCurrent(next), true, 'An in-place paint mutation needs the explicitly supplied draft revision');
  h.auxiliaryVersions.set(`draft:${draft.scope.key}`, 1);assert.equal(h.capture.isCurrent(next), false);
});

test('dependency and usage closure corruption cannot silently shrink or widen captured paint targets', () => {
  for (const kind of ['duplicate', 'foreign-page', 'missing-source', 'wrong-record']) {
    const h = harness();
    h.dependencies(() => {
      const target = { owner: 'document', id: 'other', record: h.docs.get('other') };
      if (kind === 'foreign-page') h.docs.set('other', { ...target.record, pageId: 'foreign' });
      if (kind === 'missing-source') h.docs.delete('other');
      if (kind === 'wrong-record') target.record = structuredClone(target.record);
      return { sources: kind === 'duplicate' ? [target, target] : [target] };
    });
    assert.equal(h.targets.resolveTarget(req(), h.context), null, kind);
  }
  const h = harness();h.select(['document:same', 'local:same']);
  const readScope = h.ports.selectionColorScopeForEntry;
  h.ports.selectionColorScopeForEntry = entry => { const scope = readScope(entry);scope.usages.pop();return scope; };
  assert.equal(h.targets.resolveTarget(req('selectionColors', 0, 'white'), h.context), null,
    'Every concrete native usage must survive the scope boundary');
});

test('backing readers reject malformed paint arrays and unresolved nested style index without creating synthetic slots', () => {
  const h = harness();h.docs.get('same').fills = { 0: paint('#ffffff') };
  assert.equal(h.targets.resolveTarget(req(), h.context), null);
  h.docs.get('same').fills = [paint('#ffffff')];
  const draft = h.draft('style');delete draft.stylePaintIndex;
  assert.equal(h.targets.resolveTarget(req('styleVariableDraft'), h.context), null,
    'Native nested style picker must identify the active authored index first');
  draft.tab = 'variable';
  const token = h.capture.capture(req('styleVariableDraft'));assert.ok(token);
  draft.stylePaintIndex = 50;assert.equal(h.capture.isCurrent(token), true,
    'Inactive style index is unrelated to the active variable draft paint');
});

test('existing shared installer provides a concrete mixed install then acknowledge then publication boundary', () => {
  const h = harness();h.select(['document:same', 'local:same']);
  const order = [], errors = [];
  let owner, token;
  Object.assign(h.env, { inspectorRecordBatchDepth: 0,
    withRealtimeNodeMirrorSuppressed: write => write(), withLocalHistorySuppressed: write => write(),
    syncNodeRecord(key, record) {
      assert.equal(h.env.inspectorRecordBatchDepth, 1);
      h.docs.set(key, record);h.versions.set(`document:${key}`, (h.versions.get(`document:${key}`) || 0) + 1);
      order.push('document-install');return true;
    },
    mirrorNodeMutationBatchToRealtime() {
      assert.equal(owner.isCurrent(token), true);
      assert.equal(h.state.localObjects[0].fills[0].color, '#aabbcc');order.push('realtime');
    },
    publishContextMenu() { assert.equal(owner.isCurrent(token), true);order.push('context'); },
  });
  h.env.publishInspectorRecordPlan = installed('publishInspectorRecordPlan', h.env);
  const install = installed('installInspectorRecordPlan', h.env);
  owner = createInspectorPaintCapture({ ...h.targets, getContext: () => h.context,
    cloneRecord: (_owner, record) => cloneNodeRecord(record), canUse: () => true, report: error => errors.push(error),
    consume(snapshot, _intent, protocol) {
      const nextSources = snapshot.sources.map(source => {
        const draft = { ...source.record, fills: source.record.fills.map((paint, index) => index ? paint : { ...paint, color: '#aabbcc' }) };
        return { ...source, record: source.owner === 'local' ? h.local.normalizeLocalObjectRecord(draft) : draft,
          version: source.owner === 'document' ? '1:0:0' : source.version };
      });
      const nextSlots = snapshot.slots.map(slot => h.targets.readSlot(nextSources.find(source => id(source) === id(slot)), slot));
      assert.equal(protocol.willWrite({ sources: nextSources, slots: nextSlots }), true);
      const changes = nextSources.map(source => ({ ...source,
        previousRecord: snapshot.sources.find(previous => id(previous) === id(source)).record }));
      const documentChanges = changes.filter(change => change.owner === 'document'), localChanges = changes.filter(change => change.owner === 'local');
      return install({ changes, documentChanges, localPlan: { changes: localChanges, records: localChanges.map(change => change.record) } }, {
        isCurrent: protocol.isCurrent,
        acknowledge() {
          assert.strictEqual(h.state.localObjects[0], localChanges[0].record);
          const accepted = protocol.acknowledge();order.push('acknowledged');return accepted;
        },
      });
    },
  });
  token = owner.capture(req());assert.ok(token);
  assert.equal(owner.consume(token, { kind: 'set-color' }), true);
  assert.deepEqual(errors, [], 'Native exception containment must not swallow a callback assertion');
  assert.deepEqual(order, ['document-install', 'acknowledged', 'realtime', 'context']);
  assert.equal(owner.isCurrent(token), true);
  assert.equal(h.docs.get('other').fills[0].color, '#ffffff');
});
