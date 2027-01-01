import assert from 'node:assert/strict';
import test from 'node:test';
import { createPaintDefinitionCreateOwner } from './paint-definition-create-owner.js';
import { createPaintDefinitionCreateTransaction } from './paint-definition-create-transaction.js';
import { createInspectorPaintStyleSources } from './inspector-paint-targets.js';
import { createRecordPaintTestHarness } from './paint-editor-record-test-support.mjs';
import { installedNative } from './inspector-appearance-native-test-support.mjs';
import { createVariableIdentityMap, createVariableCollectionIdentityMap, createVariableResolver } from '../data/variable-resolver.js';
import { normalizeVariableDefinitionState, cloneVariableDefinitionState } from '../data/variable-lifecycle.js';
import { variableManagerValueForMode, variableManagerValueRecord } from './variable-manager-model.js';
import { paintColorVariableId } from '../data/paint-variable-bindings.js';
import { colorStylePreviewBackground } from './color-style-editor.js';
import { documentRecordsEquivalent } from '../core/document-records.js';
import { createPaintEditorMediaInstaller } from './paint-editor-record-resources.js';
import { createImageUploadController } from './image-upload-controller.js';
import { imagePaintForCropReset, imagePaintForScaleMode } from './image-paint-editor-lifecycle.js';
const copy = value => structuredClone(value);
const key = row => JSON.stringify([row.owner, row.id]);

// Real owner -> lifecycle/plan/capture -> installed central native transaction,
// silent definition/consumer installers -> full native Undo/Redo. Canvas/UI,
// persistence and realtime transports are explicit observation ports only.
function fixture({ definitions = { collections: [], variables: [] }, gradient = false, paint = null, pencil = false, guides = false } = {}) {
  const h = createRecordPaintTestHarness({ mixed: true, collection: guides ? 'layoutGrids' : 'fills' }), { env, state, documents } = h;
  if (guides) for (const [record, mode] of [[documents.get('shape'), 'dark'], [state.localObjects[0], 'light']]) Object.assign(record, {
    variableModeBySet: [{ setId: 'theme', modeId: mode }], gridStyleRef: 'guide-style', gridStyleName: 'Guide Style',
    layoutGrids: [{ pattern: 'COLUMNS', sectionSize: 13.125, sectionCount: 4, gutterSize: 7, offset: 5,
      color: 'rgba(12,34,56,0.4)', colorVariableId: 'guide-color', variableBindings: { size: { id: 'size-alias' } }, privateGuide: true },
    { pattern: 'GRID', color: '#A1B2C3', privateSibling: true }] });
  const events = [], faults = {}, customUi = { tab: 'custom', model: 'hex', activeGradientStop: 0 };
  env.data.imageMap = { retained: '/existing.png' };
  Object.assign(env, { createPaintDefinitionCreateTransaction, createPaintEditorMediaInstaller, normalizeVariableDefinitionState, cloneVariableDefinitionState,
    createVariableIdentityMap, createVariableCollectionIdentityMap, createVariableResolver,
    variableManagerValueForMode, variableManagerValueRecord,
    variableDefinitionRevision: 0, variables: [], variableCollections: [], variableCatalogVariables: [], variableCatalogCollections: [],
    variableById: new Map(), variableCollectionById: new Map(), variableModeMapCache: new Map(), variablePaintResolutionCacheRevision: -1,
    styleNodeByRef: new Map(), inspectorRecordBatchDepth: 0, nativeVariablesManager: null, agentsPresentationReady: false, clonePaintList: copy,
    DESIGN_PENCIL_TOOL_NODE_ID: 'design-pencil', paintAuxiliaryRecordVersions: new WeakMap(),
    scheduleAssetsPublication: () => events.push('assets'), mirrorVariableDefinitionStateToRealtime: () => events.push('variables'),
    invalidateImmediateLocalObjectBranchCaches() {}, scheduleInspectorMutationRefresh: () => events.push('refresh'), publishContextMenu() {},
  });
  for (const name of ['createNativePaintDefinitionTransaction', 'localStyleNodes', 'styleRefLookupKey', 'resolveStyleNode',
    'createLocalStyleNode', 'cloneStylePaintsForNode', 'styleRefForNode', 'paintStylePatch', 'syncStyleNodeRecord',
    'localObjectFromInspectorPaintDraft', 'variableDefinitionStateForStorage', 'installVariableDefinitionState',
    'publishVariableDefinitionState', 'replaceVariableDefinitionState', 'readPaintAuxiliaryVersion', 'readPaintVariableCollection',
    'variableResolvedType', 'variableValueForMode', 'variableValueColor', 'paintAuxiliaryRecordVersion',
    'installNativePaintAuxiliaryPlan']) env[name] = installedNative(name, env);
  env.installVariableDefinitionState(normalizeVariableDefinitionState(definitions));
  if (paint) documents.get('shape').fills = [copy(paint)];
  if (gradient) documents.get('shape').fills = [env.defaultPaintForType('GRADIENT_LINEAR')];
  if (pencil) state.designPencilStrokePaints = [env.defaultPaintForType('SOLID'),
    paint ? copy(paint) : gradient ? env.defaultPaintForType('GRADIENT_LINEAR')
      : { ...env.defaultPaintForType('SOLID'), color: '#AABBCC', opacity: .7 }];
  const sync = env.syncNodeRecord;
  env.syncNodeRecord = (id, record) => {
    const existed = documents.has(id), result = sync(id, record);
    if (!existed && record) env.nodes.push(record);
    if (!record) { documents.delete(id);const i = env.nodes.findIndex(row => row?.id === id || row === null);if (i >= 0) env.nodes.splice(i, 1); }
    return result;
  };
  const rebuild = env.rebuildNodeCollections;
  env.rebuildNodeCollections = () => { rebuild();env.styleNodeByRef.clear();for (const node of env.nodes) if (node.styleType) env.styleNodeByRef.set(node.id, node); };
  const styles = createInspectorPaintStyleSources({ localStyleNodes: env.localStyleNodes, readProviderStyles: () => [],
    resolveStyleNode: env.resolveStyleNode, identity: env.contextMenuIdentity,
    readDocumentVersion: id => env.inspectorPositionRecordVersions.get(`document:${id}`) || 0 });
  const readSource = (owner, id, context) => {
    if (pencil && owner === 'tool' && id === env.DESIGN_PENCIL_TOOL_NODE_ID) {
      const record = state.designPencilStrokePaints;
      return record ? { owner, id, record, version: env.readPaintAuxiliaryVersion(owner, id, record) } : null;
    }
    if (pencil && owner === 'page') {
      const record = env.pageById.get(id);
      return record ? { owner, id, record, version: env.readPaintAuxiliaryVersion(owner, id, record) } : null;
    }
    if (owner === 'variable') { const record = env.variableById.get(id);return record ? { owner, id, record, version: env.readPaintAuxiliaryVersion(owner, id, record) } : null; }
    if (owner === 'style') { const record = styles.readStyle(id);return record ? { owner, id, record, version: styles.readStyleVersion(id, record) } : null; }
    return h.native.readSource(owner, id, context);
  };
  const readCatalog = () => ({ styles: styles.readCatalogStyles(), variables: env.variables, collections: env.variableCollections });
  function entrance() {
    const targets = pencil ? [{ owner: 'tool', id: env.DESIGN_PENCIL_TOOL_NODE_ID }]
      : env.selectedInspectorSelectionModel().entries.map(row => ({ owner: row.owner, id: row.sourceId }));
    const sources = targets.map(row => readSource(row.owner, row.id, h.scope)), catalog = readCatalog();
    if (pencil) sources.push(readSource('page', state.pageId, h.scope));
    sources.push(...catalog.styles.map(row => readSource('style', row.id, h.scope)), ...catalog.variables.map(row => readSource('variable', row.id, h.scope)));
    const dependencies = catalog.collections.map(row => ({ kind: 'collection', id: row.id, ...env.readPaintVariableCollection(row.id) }));
    const request = { collection: pencil ? 'designPencilStrokes' : guides ? 'layoutGrids' : 'fills', index: pencil ? 1 : 0 };
    const snapshot = { sources, context: { ...h.scope }, request,
      slots: targets.map(row => h.native.readSlot(sources.find(source => key(source) === key(row)), { ...row, ...request })) };
    const transfer = { targets, primary: targets[0], parents: new Map(), dependencies,
      catalog: { styles: sources.filter(row => row.owner === 'style'), variables: sources.filter(row => row.owner === 'variable'), collections: dependencies } };
    return { snapshot, transfer };
  }
  const native = { ...env, pencilToolId: env.DESIGN_PENCIL_TOOL_NODE_ID, readSource, readSlot: h.native.readSlot, readCatalog,
    contextCurrent: context => JSON.stringify(context) === JSON.stringify(h.scope),
    readDependency: (kind, id) => kind === 'collection' ? env.readPaintVariableCollection(id) : null,
    canEdit: source => !source.record.locked && h.scope.editable, projectLocal: env.inspectorNodeForLocalObject,
    localObjectFromInspectorPaintDraft: env.localObjectFromInspectorPaintDraft, collectionWritable: row => !row.remote,
    collectionRows: (collections, variables) => collections.map(row => ({ ...row, variables: variables.filter(variable => variable.collectionId === row.id) })),
    createStyle: env.createLocalStyleNode, parseColor: env.utils.parseColorString,
    nextCollectionId: () => 'created-collection', nextModeId: () => 'created-mode', nextVariableId: () => 'created-variable', nextCollectionName: value => value,
    equivalent: documentRecordsEquivalent, parseColorString: env.utils.parseColorString, clamp: env.utils.clamp,
    localSolidPaint: () => assert.fail('Definition draft never executes Draw policy'), readDrawDefaults: () => null,
    pageBackgroundSyntheticPaint: () => assert.fail('Definition draft never reads page paint'), currentPageStoredBackgroundColor: () => assert.fail('Definition draft never reads page paint'),
    colorStylePreviewBackground, paintColorVariableId, designVariableDisplayName: variable => variable.name,
    selectionColorStackPreview: paints => colorStylePreviewBackground(paints, { backgroundForPaint: paint => paint.color }),
    presentation(resources) { return { ...env, variableById: resources.variableById, variableResolver: resources.variableResolver,
      activeVariableModesForNode: () => resources.activeModes, localStyleNodes: () => resources.localStyleRecords,
      variableCollectionRows: () => native.collectionRows(resources.collectionRecords, resources.variableRecords) }; },
    readCustomUi: () => customUi, canSampleColor: () => true, sampleColor: (...args) => faults.sample?.(...args),
    mediaKindForBlob: createImageUploadController({ SUPPORTED_PASTE_IMAGE_MIME: /^image\/(png|jpeg)$/i }).mediaKindForBlob,
    prepareMediaAsset: (...args) => faults.upload?.(...args), hint: (message, ms) => events.push({ message, ms }),
    resolveCustomMediaUrl(paint, { kind, imageMap }) {
      const keys = kind === 'video' ? [paint.videoRef, paint.assetRef] : [paint.imageRef, paint.imageHash, paint.posterRef];
      const ref = keys.find(id => id && (imageMap[id] || env.data.imageMap[id]));
      return ref ? imageMap[ref] || env.data.imageMap[ref] : kind === 'video' ? paint.videoUrl || '' : paint.imageUrl || paint.posterUrl || '';
    },
    publishUi() { events.push('ui');faults.ui?.(); }, report(error) { events.push(error.message); },
    createTransaction(capture) { return env.createNativePaintDefinitionTransaction({ readSource, readSlot: h.native.readSlot,
      beforeBegin: (snapshot, metadata) => { faults.before?.(snapshot, metadata);return metadata.isCurrent(); }, persist: metadata => { events.push('persist');return metadata.isCurrent(); },
      publishUi: () => native.publishUi(), report: native.report }, capture); },
  };
  env.mirrorNodeMutationBatchToRealtime = () => events.push('nodes');
  const owner = createPaintDefinitionCreateOwner(native);
  function open(entryType = 'variable') {
    const captured = entrance();let accepted = false;
    const result = owner.open(captured.snapshot, captured.transfer, { kind: 'create-definition', entryType },
      { isCurrent: () => true, acceptUnchanged() { assert.equal(accepted, false);accepted = true;return true; } });
    assert.equal(result?.accepted, true, events.join('\n'));return result.definitionToken;
  }
  const snapshot = () => ({ records: h.records(), definitions: env.variableDefinitionStateForStorage(), styles: copy(env.localStyleNodes('FILL')),
    ...(pencil ? { pencilPaints: copy(state.designPencilStrokePaints) } : {}) });
  const openCustom = token => {
    assert.equal(owner.definition.command(token, { kind: 'alias-open', tab: 'custom' }).accepted, true);
    const captureToken = owner.definition.captureCustom(token), editor = owner.definition.custom.open({ collection: 'styleVariableDraft', index: 0, captureToken });
    assert.ok(editor);return { token: editor, operation: { editorToken: editor, signal: new AbortController().signal,
      isCurrent: () => owner.definition.custom.isCurrent(editor) } };
  };
  return { ...h, native, owner, open, openCustom, entrance, snapshot, events, faults, customUi };
}

for (const kind of ['style', 'variable']) test(`captured Guide Color ${kind} owner preserves authored alpha across different consumer modes and full native history`, () => {
  const definitions = { collections: [{ id: 'theme', defaultModeId: 'light', modes: [{ id: 'light' }, { id: 'dark' }] }],
    variables: [{ id: 'guide-color', collectionId: 'theme', name: 'Guide Source', resolvedType: 'COLOR', scopes: ['ALL_SCOPES'],
      values: [{ modeId: 'light', value: { color: { r: 17 / 255, g: 34 / 255, b: 51 / 255, a: .18 } } },
        { modeId: 'dark', value: { color: { r: 221 / 255, g: 238 / 255, b: 1, a: .8 } } }] }] };
  const f = fixture({ guides: true, definitions }), before = f.snapshot(), token = f.open(kind), api = f.owner.definition;
  const form = api.read(token);assert.equal(form.snapshot.collection, 'layoutGrids');
  if (kind === 'style') { assert.equal(form.snapshot.rows.length, 1);assert.equal(form.snapshot.rows[0].hex, 'DDEEFF');assert.equal(form.snapshot.rows[0].opacityLabel, '40'); }
  assert.equal(api.input(token, { kind: 'definition-metadata', field: 'name' }, 'Guide Definition', { composing: false }).accepted, true);
  assert.deepEqual(f.snapshot(), before);
  assert.equal(api.command(token, { kind: 'definition-submit' }).accepted, true);assert.equal(f.localHistory.undo.length, 1);
  const after = f.snapshot();
  for (const domain of ['documents', 'locals']) {
    const expected = copy(before.records[domain][0]);expected.layoutGrids[0].color = kind === 'style' || domain === 'documents'
      ? 'rgba(221, 238, 255, 0.4)' : 'rgba(17, 34, 51, 0.4)';
    expected.gridStyleRef = null;expected.gridStyleName = '';
    if (kind === 'style') delete expected.layoutGrids[0].colorVariableId;
    else expected.layoutGrids[0].colorVariableId = 'created-variable';
    assert.deepEqual(after.records[domain].find(row => row.id === expected.id), expected);
  }
  if (kind === 'style') assert.deepEqual(after.styles[0].fills, [{ type: 'SOLID', color: 'rgba(221, 238, 255, 1)', opacity: .4, visible: true, blendMode: 'NORMAL' }]);
  assert.equal(f.env.undoLocalHistory(), true);assert.deepEqual(f.snapshot(), before);
  assert.equal(f.env.redoLocalHistory(), true);assert.deepEqual(f.snapshot(), after);
});

for (const entryType of ['style', 'variable']) test(`Pencil definition owner uses captured native array for form drafts, complete creation and real Undo/Redo`, () => {
  const f = fixture({ pencil: true }), before = f.snapshot(), token = f.open(entryType), api = f.owner.definition;
  assert.equal(api.read(token).snapshot.tab, entryType);
  assert.equal(api.input(token, { kind: 'definition-metadata', field: 'name' }, 'Tool color', { composing: false }).accepted, true);
  if (entryType === 'style') {
    assert.equal(api.input(token, { kind: 'definition-paint', sourceIndex: 1, field: 'color' }, '119955', { composing: false }).accepted, true);
  } else assert.equal(api.input(token, { kind: 'definition-value', field: 'opacity' }, '42', { composing: false }).accepted, true);
  assert.deepEqual(f.snapshot(), before, 'Color form edits are drafts, not tool or document writes');
  assert.equal(api.command(token, { kind: 'definition-submit' }).accepted, true, f.events.join('\n'));
  assert.equal(api.read(token), null);assert.equal(f.localHistory.undo.length, 1);
  const after = f.snapshot();assert.deepEqual(after.records.locals, before.records.locals);
  assert.deepEqual(after.records.documents.filter(record => !record.styleType), before.records.documents);
  if (entryType === 'variable') {
    assert.deepEqual(after.pencilPaints[0], before.pencilPaints[0]);assert.equal(after.pencilPaints[1].opacity, 1);
    assert.equal(after.pencilPaints[1].colorVariableId, 'created-variable');
  } else assert.equal(f.env.colorHexToken(after.pencilPaints[1].color), '119955');
  assert.equal(f.env.undoLocalHistory(), true);assert.deepEqual(f.snapshot(), before);
  assert.equal(f.env.redoLocalHistory(), true);assert.deepEqual(f.snapshot(), after);
});

test('Pencil nested Custom edits belong only to the independent definition draft until native creation accepts them', () => {
  const f = fixture({ pencil: true, gradient: true }), before = f.snapshot(), token = f.open('style');
  assert.equal(f.owner.definition.command(token, { kind: 'definition-paint-open', sourceIndex: 1 }).accepted, true);
  const api = f.owner.definition.custom, captureToken = f.owner.definition.captureCustom(token);
  const editor = api.open({ collection: 'styleVariableDraft', index: 0, captureToken });assert.ok(editor);
  const custom = { token: editor, operation: { editorToken: editor, signal: new AbortController().signal,
    isCurrent: () => api.isCurrent(editor) } };
  const begun = api.begin(custom.token, { kind: 'field', field: 'hex', gradientStopIndex: 1 }, 'field', custom.operation);
  assert.ok(begun);assert.equal(api.preview(custom.token, begun.token, '119955', custom.operation).accepted, true);
  assert.equal(api.finish(custom.token, begun.token, 'enter', custom.operation).accepted, true);
  assert.deepEqual(f.snapshot(), before);assert.equal(f.localHistory.undo.length, 0);
  assert.equal(f.owner.definition.command(token, { kind: 'definition-submit' }).accepted, true, f.events.join('\n'));
  assert.equal(f.env.colorHexToken(f.state.designPencilStrokePaints[1].gradientStops[1].color), '119955');
  assert.equal(f.localHistory.undo.length, 1);f.env.undoLocalHistory();assert.deepEqual(f.snapshot(), before);
});

test('Pencil creation rejects a later foreign tool array without modifying the replacement', () => {
  const f = fixture({ pencil: true }), token = f.open('variable');
  const foreign = [{ ...f.state.designPencilStrokePaints[0], color: '#FF0000' }];
  f.state.designPencilStrokePaints = foreign;
  assert.equal(f.owner.definition.isCurrent(token), false);
  assert.equal(f.owner.definition.command(token, { kind: 'definition-submit' }).accepted, false);
  assert.equal(f.state.designPencilStrokePaints, foreign);assert.equal(f.localHistory.undo.length, 0);
});

test('Pencil variable aliases resolve captured page modes instead of the current selected document mode', () => {
  const definitions = { collections: [{ id: 'colors', name: 'Colors', defaultModeId: 'day',
    modes: [{ id: 'day', name: 'Day' }, { id: 'night', name: 'Night' }] }],
  variables: [{ id: 'base', collectionId: 'colors', name: 'Base', resolvedType: 'COLOR', scopes: ['STROKE'],
    valuesByMode: { day: { type: 'COLOR', color: { r: 1, g: 0, b: 0, a: .2 } },
      night: { type: 'COLOR', color: { r: 0, g: 0, b: 1, a: .6 } } } }] };
  const f = fixture({ pencil: true, definitions, paint: { type: 'SOLID', color: '#FF0000',
    colorVariableId: 'base', opacity: 1, visible: true } });
  f.env.currentPage().variableModeBySet = [{ setId: 'colors', modeId: 'night' }];
  f.documents.get('shape').variableModeBySet = [{ setId: 'colors', modeId: 'day' }];
  const before = f.snapshot(), token = f.open('variable');
  assert.equal(f.owner.definition.command(token, { kind: 'definition-submit' }).accepted, true, f.events.join('\n'));
  assert.deepEqual(f.env.rgbaParts(f.state.designPencilStrokePaints[1].color), { r: 0, g: 0, b: 255, a: .6 });
  assert.deepEqual(f.state.designPencilStrokePaints[0], before.pencilPaints[0]);
  assert.deepEqual(f.snapshot().records, before.records);
  f.env.undoLocalHistory();assert.deepEqual(f.snapshot(), before);
});

for (const entryType of ['style', 'variable']) test(`owner ${entryType} open, fields and submit use installed silent transaction and full Undo/Redo`, () => {
  const f = fixture(), before = f.snapshot(), token = f.open(entryType), api = f.owner.definition;
  assert.equal(api.read(token).snapshot.tab, entryType);
  assert.equal(api.input(token, { kind: 'definition-metadata', field: 'name' }, 'Created once', { composing: false }).accepted, true);
  if (entryType === 'style') api.input(token, { kind: 'definition-metadata', field: 'description' }, '  Meaning  ', { composing: false });
  else api.input(token, { kind: 'definition-value', field: 'opacity' }, '42', { composing: false });
  assert.equal(f.localHistory.undo.length, 0);
  assert.equal(api.command(token, { kind: 'definition-submit' }).accepted, true, f.events.join('\n'));
  assert.equal(api.read(token), null);assert.equal(f.localHistory.undo.length, 1);
  const after = f.snapshot();assert.notDeepEqual(after, before);
  if (entryType === 'style') { assert.equal(after.styles[0].name, 'Created once');assert.equal(after.styles[0].description, 'Meaning'); }
  else assert.equal(after.definitions.variables[0].name, 'Created once');
  for (let i = 0; i < 2; i++) { f.env.undoLocalHistory();assert.deepEqual(f.snapshot(), before);f.env.redoLocalHistory();assert.deepEqual(f.snapshot(), after); }
});

test('owner live Add/Remove survives own deleted last slot and Cancel retains only actual structural history', () => {
  const f = fixture(), before = f.snapshot(), token = f.open('style'), api = f.owner.definition;
  for (const kind of ['definition-add', 'definition-remove', 'definition-remove']) {
    assert.equal(api.command(token, { kind, sourceIndex: 0 }).accepted, true, f.events.join('\n'));
    assert.ok(api.read(token));
  }
  assert.deepEqual(f.documents.get('shape').fills, []);assert.deepEqual(f.state.localObjects[0].fills, []);
  assert.equal(api.command(token, { kind: 'definition-submit' }).accepted, false);
  assert.equal(api.close(token), true);assert.equal(f.localHistory.undo.length, 3);
  for (let i = 0; i < 3; i++) f.env.undoLocalHistory();assert.deepEqual(f.snapshot(), before);
});

test('owner Custom opacity keeps draft private until native final Create', () => {
  const f = fixture(), before = f.snapshot(), definition = f.open(), custom = f.openCustom(definition), engine = f.owner.definition.custom;
  const gesture = engine.begin(custom.token, { kind: 'field', field: 'opacity' }, 'field', custom.operation);assert.ok(gesture);
  assert.equal(engine.preview(custom.token, gesture.token, '37', custom.operation).accepted, true);
  assert.equal(engine.finish(custom.token, gesture.token, 'escape', custom.operation).accepted, true);
  assert.equal(engine.read(custom.token, f.customUi).color.alpha.value, 37);assert.deepEqual(f.snapshot(), before);
  assert.equal(f.owner.definition.command(definition, { kind: 'definition-submit' }).accepted, true);
  assert.equal(f.localHistory.undo.length, 1);f.env.undoLocalHistory();assert.deepEqual(f.snapshot(), before);
});

test('owner Custom nested stop projects exact stop controls and edits only that captured stop', () => {
  const f = fixture({ gradient: true }), definition = f.open('style');
  f.owner.definition.command(definition, { kind: 'definition-paint-open', sourceIndex: 0 });
  const captureToken = f.owner.definition.captureCustom(definition), engine = f.owner.definition.custom;
  const token = engine.open({ collection: 'styleVariableDraft', index: 0, captureToken });assert.ok(token);
  const operation = { editorToken: token, signal: new AbortController().signal, isCurrent: () => engine.isCurrent(token) };
  const nested = engine.readNested(token, f.customUi, 1);
  assert.equal(nested.target.gradientStopIndex, 1);assert.equal(nested.color.visible, true);assert.equal(nested.gradient, null);
  const parent = engine.read(token, f.customUi), untouched = parent.gradient.stops[0];
  const gesture = engine.begin(token, { kind: 'field', field: 'hex', gradientStopIndex: 1 }, 'field', operation);assert.ok(gesture);
  assert.equal(engine.preview(token, gesture.token, 'ABCDEF', operation).accepted, true);
  assert.equal(engine.finish(token, gesture.token, 'enter', operation).accepted, true);
  assert.deepEqual(engine.read(token, f.customUi).gradient.stops[0], untouched);
  assert.equal(engine.readNested(token, f.customUi, 1).color.hex, 'ABCDEF');assert.equal(f.localHistory.undo.length, 0);
});

const definitions = {
  collections: ['destination', 'library'].map(id => ({ id, name: id, defaultModeId: 'wide', modes: [{ id: 'wide', name: 'Wide' }] })),
  variables: [{ id: 'alias', collectionId: 'library', name: 'Palette/Red', resolvedType: 'COLOR', scopes: ['ALL_FILLS'],
    valuesByMode: { wide: { type: 'COLOR', color: { r: 1, g: 0, b: 0, a: .6 } } } }],
};
test('owner alias catalog/search/select resolves captured definitions and creates one all-consumer alias definition', () => {
  const f = fixture({ definitions }), before = f.snapshot(), token = f.open(), api = f.owner.definition;
  assert.equal(api.command(token, { kind: 'alias-open', tab: 'libraries' }).accepted, true);
  assert.deepEqual(api.read(token).alias.groups.flatMap(group => group.rows.map(row => row.id)), ['alias']);
  api.input(token, { kind: 'alias-search' }, 'missing', { composing: false });assert.equal(api.read(token).alias.groups.length, 0);
  api.input(token, { kind: 'alias-search' }, 'Red', { composing: false });
  assert.equal(api.command(token, { kind: 'alias-select', id: 'alias' }).accepted, true);
  assert.equal(api.read(token).snapshot.alias.shown, true);assert.deepEqual(f.snapshot(), before);
  assert.equal(api.command(token, { kind: 'definition-submit' }).accepted, true, f.events.join('\n'));
  const created = f.env.variables.find(row => row.id === 'created-variable');
  assert.equal(created.values.find(row => row.modeId === 'wide').value.id, 'alias');
  assert.equal(f.localHistory.undo.length, 1);f.env.undoLocalHistory();assert.deepEqual(f.snapshot(), before);
});

test('owner reachable media fields/mode/rotation use real native plans in private style draft', () => {
  const f = fixture({ paint: { type: 'IMAGE', imageRef: 'original-resource', scaleMode: 'TILE', scale: 1.2, opacity: .8,
    imageAdjustments: { exposure: 4 }, retained: 'asset metadata' } }), before = f.snapshot(), definition = f.open('style');
  f.owner.definition.command(definition, { kind: 'definition-paint-open', sourceIndex: 0 });
  const captureToken = f.owner.definition.captureCustom(definition), engine = f.owner.definition.custom;
  const token = engine.open({ collection: 'styleVariableDraft', index: 0, captureToken });
  const op = { editorToken: token, signal: new AbortController().signal, isCurrent: () => engine.isCurrent(token) };
  for (const [control, initial, value] of [ [{ kind: 'field', field: 'scale' }, '120', '175'],
    [{ kind: 'media-adjustment', field: 'exposure' }, '4', '22'] ]) {
    const gesture = engine.begin(token, control, 'field', op);assert.ok(gesture);assert.equal(gesture.value, initial);
    assert.equal(engine.preview(token, gesture.token, value, op).accepted, true);assert.equal(engine.finish(token, gesture.token, 'enter', op).accepted, true);
  }
  assert.equal(engine.read(token, f.customUi).media.tileScale.value, 175);
  assert.equal(engine.read(token, f.customUi).media.adjustments.find(row => row.key === 'exposure').value, 22);
  assert.equal(engine.execute(token, { kind: 'media-rotate' }, op), true);
  assert.equal(engine.execute(token, { kind: 'media-mode', value: 'FIT' }, op), true);
  assert.equal(engine.read(token, f.customUi).media.scaleMode, 'FIT');assert.deepEqual(f.snapshot(), before);
  assert.equal(f.owner.definition.command(definition, { kind: 'definition-submit' }).accepted, true, f.events.join('\n'));
  const paint = f.env.localStyleNodes('FILL')[0].fills[0];assert.equal(paint.imageRef, 'original-resource');assert.equal(paint.retained, 'asset metadata');
  assert.equal(paint.imageAdjustments.exposure, 22);assert.equal(paint.scaleMode, 'FIT');
  f.env.undoLocalHistory();assert.deepEqual(f.snapshot(), before);
});

test('owner reachable pattern scalar/enum and gradient selection keep native geometry/value policy', () => {
  const f = fixture({ paint: { type: 'PATTERN', patternScale: 1.25, patternSpacingX: 5, patternSpacingY: 10, patternTileType: 'RECTANGULAR' } });
  const definition = f.open('style');f.owner.definition.command(definition, { kind: 'definition-paint-open', sourceIndex: 0 });
  const ticket = f.owner.definition.captureCustom(definition), engine = f.owner.definition.custom;
  const token = engine.open({ collection: 'styleVariableDraft', index: 0, captureToken: ticket });
  const op = { editorToken: token, signal: new AbortController().signal, isCurrent: () => engine.isCurrent(token) };
  for (const [field, initial, value] of [['scale', '125%', '150%'], ['spacing-x', '5%', '30'], ['spacing-y', '10%', '-2']]) {
    const start = engine.begin(token, { kind: 'pattern-field', field }, 'field', op);assert.ok(start);assert.equal(start.value, initial);
    assert.equal(engine.preview(token, start.token, value, op).accepted, true);engine.finish(token, start.token, 'enter', op);
  }
  assert.equal(engine.execute(token, { kind: 'pattern-setting', field: 'tile-type', value: 'HEXAGONAL' }, op), true);
  assert.equal(engine.execute(token, { kind: 'pattern-setting', field: 'anchor', value: 'BOTTOM_RIGHT' }, op), true);
  assert.equal(engine.read(token, f.customUi).pattern.tileTypes.find(row => row.selected).value, 'HEXAGONAL');
  assert.equal(engine.read(token, f.customUi).pattern.anchors.find(row => row.selected).value, 'BOTTOM_RIGHT');
  assert.equal(f.owner.definition.close(definition), true);assert.equal(f.localHistory.undo.length, 0);
  const g = fixture({ gradient: true }), def = g.open('style');g.owner.definition.command(def, { kind: 'definition-paint-open', sourceIndex: 0 });
  const captureToken = g.owner.definition.captureCustom(def), gradient = g.owner.definition.custom;
  const gt = gradient.open({ collection: 'styleVariableDraft', index: 0, captureToken }), go = { ...op, editorToken: gt, isCurrent: () => gradient.isCurrent(gt) };
  assert.deepEqual(gradient.execute(gt, { kind: 'gradient-select', stopIndex: 1 }, go), { accepted: true, ui: { activeGradientStop: 1 } });
  assert.equal(gradient.execute(gt, { kind: 'gradient-select', stopIndex: 9 }, go), false);assert.equal(g.localHistory.undo.length, 0);
});

test('owner disposal aborts exact Custom request and retires definition without draft writes or history', async () => {
  const f = fixture(), before = f.snapshot(), definition = f.open(), custom = f.openCustom(definition);let resolve, signal;
  f.faults.sample = operation => { signal = operation.signal;return new Promise(done => { resolve = done; }); };
  const request = f.owner.definition.custom.request(custom.token, { kind: 'eyedropper' }, custom.operation);
  assert.equal(signal.aborted, false);f.owner.dispose();assert.equal(signal.aborted, true);
  resolve({ sRGBHex: '#FF0000' });assert.equal(await request, false);
  assert.equal(f.owner.definition.isCurrent(definition), false);assert.equal(f.owner.definition.custom.isCurrent(custom.token), false);
  assert.deepEqual(f.snapshot(), before);assert.equal(f.localHistory.undo.length, 0);
});

test('owner exposes only actual active definition transaction identity during native begin and clears it at terminal', () => {
  const f = fixture(), token = f.open();let observed;
  assert.equal(f.owner.interaction(), null);
  f.faults.before = (_snapshot, metadata) => {
    observed = f.owner.interaction();assert.equal(observed, metadata.interactionId);
    assert.equal(f.owner.definition.command(token, { kind: 'definition-submit' }).accepted, false, 'pending lifecycle never reenters its own transaction');
  };
  assert.equal(f.owner.definition.command(token, { kind: 'definition-submit' }).accepted, true);
  assert.match(observed, /^paint-definition:/);assert.equal(f.owner.interaction(), null);
});

test('owner resolves captured local parent lineage without borrowing colliding document ancestor mode', () => {
  const modes = { collections: [{ id: 'modes', name: 'Modes', defaultModeId: 'wide', modes: [{ id: 'wide', name: 'Wide' }, { id: 'compact', name: 'Compact' }] }],
    variables: [{ id: 'alias', collectionId: 'modes', name: 'Color', resolvedType: 'COLOR', scopes: ['ALL_FILLS'],
      valuesByMode: { wide: { type: 'COLOR', color: { r: 1, g: 0, b: 0, a: 1 } }, compact: { type: 'COLOR', color: { r: 0, g: 0, b: 1, a: 1 } } } }] };
  const f = fixture({ definitions: modes }), child = f.state.localObjects[0], pageId = child.pageId;
  child.parentId = 'collision';child.parentOwner = 'local';child.fills = [{ type: 'SOLID', color: '#FF0000', opacity: 1, colorVariableId: 'alias' }];
  const documentParent = { id: 'collision', pageId, parentId: pageId, type: 'FRAME', variableModeBySet: [{ setId: 'modes', modeId: 'wide' }] };
  const localParent = { id: 'collision', pageId, parentId: 'collision', parentOwner: 'document', kind: 'frame',
    x: 0, y: 0, width: 100, height: 100, variableModeBySet: [{ setId: 'modes', modeId: 'compact' }] };
  f.documents.set(documentParent.id, documentParent);f.state.localObjects.push(localParent);
  const { snapshot, transfer } = f.entrance();
  for (const target of [{ owner: 'document', id: 'collision' }, { owner: 'local', id: 'collision' }]) snapshot.sources.push({ ...target, ...f.native.readSource(target.owner, target.id, snapshot.context) });
  transfer.primary = { owner: 'local', id: child.id };
  transfer.parents.set(key(transfer.primary), { owner: 'local', id: 'collision' });
  transfer.parents.set(key({ owner: 'local', id: 'collision' }), { owner: 'document', id: 'collision' });
  const result = f.owner.open(snapshot, transfer, { kind: 'create-definition', entryType: 'variable' }, { isCurrent: () => true, acceptUnchanged: () => true });
  assert.equal(result.accepted, true);
  assert.equal(f.owner.definition.read(result.definitionToken).snapshot.direct.hex, '0000FF');
});

function mediaFixture(type = 'IMAGE') {
  const paint = { type, imageRef: 'retained', opacity: .37, retained: { decoded: true }, scaleMode: 'FIT',
    ...(type === 'VIDEO' ? { videoRef: 'retained', videoUrl: '/old.mp4' } : {}) };
  const f = fixture({ paint }), before = f.snapshot(), definition = f.open('style');
  f.owner.definition.command(definition, { kind: 'definition-paint-open', sourceIndex: 0 });
  const engine = f.owner.definition.custom, captureToken = f.owner.definition.captureCustom(definition);
  const token = engine.open({ collection: 'styleVariableDraft', index: 0, captureToken });assert.ok(token);
  const operation = { editorToken: token, signal: new AbortController().signal, isCurrent: () => engine.isCurrent(token) };
  return { ...f, paint, before, definition, engine, token, operation };
}

for (const media of ['image', 'video']) test(`owner ${media} upload uses real asset conversion, private preview, then full Create/Undo/Redo`, async () => {
  const f = mediaFixture(media.toUpperCase()), beforeMap = copy(f.env.data.imageMap);
  const file = { type: media === 'image' ? 'image/png' : 'video/mp4', name: `new.${media}` };
  const asset = { mediaType: media.toUpperCase(), assetUrl: '/canonical/new', renderUrl: '/signed/new', sha256: 'abc123',
    naturalWidth: 450, naturalHeight: 230, mediaName: 'Uploaded', duration: 7,
    posterSha256: 'def456', posterAssetUrl: '/canonical/poster', posterRenderUrl: '/signed/poster' };
  f.faults.upload = async (actual, operation) => {
    assert.equal(actual, file);assert.equal(operation.documentId, f.scope.documentId);assert.equal(operation.isCurrent(), true);
    assert.deepEqual(f.snapshot(), f.before);assert.deepEqual(f.env.data.imageMap, beforeMap);return asset;
  };
  let projectedDuringPublish = false;
  f.faults.ui = () => {
    const current = f.engine.read(f.token, f.customUi);
    if (current?.media.mediaName === 'Uploaded') {
      projectedDuringPublish = true;
      assert.equal(current.media.assetUrl, media === 'image' ? '/signed/new' : '/signed/poster');
      if (media === 'video') assert.equal(current.media.videoUrl, '/signed/new');
      assert.deepEqual(f.env.data.imageMap, beforeMap, 'draft publication never installs canonical resources');
    }
  };
  assert.equal(await f.engine.request(f.token, { kind: 'media-file', media, file }, f.operation), true);
  assert.equal(projectedDuringPublish, true);f.faults.ui = null;
  if (media === 'image') assert.ok(f.owner.definition.read(f.definition).snapshot.rows[0].preview.includes('/signed/new'));
  else {
    // Native color-style stack chips use the generic VIDEO background; only
    // the open media panel renders the poster. Do not invent an image chip.
    const paint = createImageUploadController({ data: { imageMap: {} } }).mediaPaintFromAsset(asset, f.paint);
    assert.equal(f.owner.definition.read(f.definition).snapshot.rows[0].preview, colorStylePreviewBackground([paint], {
      backgroundForPaint: value => f.native.paintPreviewBackground(value, f.native.paintDisplayColor(value, 'transparent')),
    }));
  }
  assert.deepEqual(f.snapshot(), f.before);assert.equal(f.localHistory.undo.length, 0);
  // Exactly the existing native converter footprint, including metadata, alpha,
  // canonical URLs and video poster policy. Never reproduce converter math here.
  const scratch = { imageMap: {} }, expected = createImageUploadController({ data: scratch }).mediaPaintFromAsset(asset, f.paint);
  assert.equal(f.owner.definition.command(f.definition, { kind: 'definition-submit' }).accepted, true, JSON.stringify(f.events));
  assert.deepEqual(f.env.localStyleNodes('FILL')[0].fills[0], expected);
  assert.deepEqual(f.env.data.imageMap, { ...beforeMap, ...scratch.imageMap });assert.equal(f.localHistory.undo.length, 1);
  const after = f.snapshot();for (let n = 0; n < 2; n++) {
    f.env.undoLocalHistory();assert.deepEqual(f.snapshot(), f.before);
    f.env.redoLocalHistory();assert.deepEqual(f.snapshot(), after);
  }
});

test('owner upload cancellation, foreign scope, wrong MIME and field replacement reject without resources/history', async () => {
  for (const retire of ['cancel', 'scope', 'field']) {
    const f = mediaFixture(), map = copy(f.env.data.imageMap);let done, signal;
    f.faults.upload = (_file, operation) => { signal = operation.signal;return new Promise(resolve => { done = resolve; }); };
    const pending = f.engine.request(f.token, { kind: 'media-file', media: 'image', file: { type: 'image/png' } }, f.operation);
    if (retire === 'cancel') f.owner.definition.close(f.definition);
    if (retire === 'scope') f.scope.pageRevision++;
    if (retire === 'field') {
      const gesture = f.engine.begin(f.token, { kind: 'media-adjustment', field: 'exposure' }, 'field', f.operation);
      assert.ok(gesture);assert.equal(f.engine.preview(f.token, gesture.token, '20', f.operation).accepted, true);
      f.engine.finish(f.token, gesture.token, 'enter', f.operation);assert.equal(signal.aborted, true);
    }
    done({ mediaType: 'IMAGE', assetUrl: '/late.png', sha256: 'abc' });assert.equal(await pending, false);
    assert.deepEqual(f.env.data.imageMap, map);assert.deepEqual(f.snapshot(), f.before);assert.equal(f.localHistory.undo.length, 0);
  }
  const f = mediaFixture();f.faults.upload = () => assert.fail('wrong MIME rejected before upload');
  assert.equal(await f.engine.request(f.token, { kind: 'media-file', media: 'image', file: { type: 'video/mp4' } }, f.operation), false);
});

test('owner upload Cancel and tab reseed discard private resource map; final plan includes only referenced assets', async () => {
  for (const action of ['cancel', 'tab']) {
    const f = mediaFixture(), map = copy(f.env.data.imageMap);
    f.faults.upload = async () => ({ mediaType: 'IMAGE', assetUrl: '/discard.png', renderUrl: '/signed/discard', sha256: 'abc' });
    assert.equal(await f.engine.request(f.token, { kind: 'media-file', media: 'image', file: { type: 'image/png' } }, f.operation), true);
    if (action === 'cancel') f.owner.definition.close(f.definition);
    else {
      f.owner.definition.command(f.definition, { kind: 'definition-tab', tab: 'variable' });
      assert.equal(f.owner.definition.command(f.definition, { kind: 'definition-submit' }).accepted, true);
      f.env.undoLocalHistory();assert.deepEqual(f.snapshot(), f.before);
    }
    assert.deepEqual(f.env.data.imageMap, map);assert.equal(f.engine.isCurrent(f.token), false);
  }
});

test('owner repeated uploads publish only the final referenced resource and rejected draft publication installs none', async () => {
  const f = mediaFixture();let n = 0;
  f.faults.upload = async () => ({ mediaType: 'IMAGE', assetUrl: `/asset-${++n}`, renderUrl: `/signed-${n}`, sha256: String(n).repeat(8) });
  for (let i = 0; i < 2; i++) assert.equal(await f.engine.request(f.token,
    { kind: 'media-file', media: 'image', file: { type: 'image/png' } }, f.operation), true);
  assert.deepEqual(f.env.data.imageMap, { retained: '/existing.png' });
  f.engine.close(f.token);
  assert.ok(f.owner.definition.read(f.definition).snapshot.rows[0].preview.includes('/signed-2'));
  assert.equal(f.owner.definition.command(f.definition, { kind: 'definition-submit' }).accepted, true);
  assert.deepEqual(f.env.data.imageMap, { retained: '/existing.png', 'local-asset-22222222': '/signed-2' });
  const rejected = mediaFixture();rejected.faults.upload = f.faults.upload;
  rejected.faults.ui = () => { throw new Error('publication failed'); };
  assert.equal(await rejected.engine.request(rejected.token,
    { kind: 'media-file', media: 'image', file: { type: 'image/png' } }, rejected.operation), false);
  assert.deepEqual(rejected.env.data.imageMap, { retained: '/existing.png' });
  assert.deepEqual(rejected.snapshot(), rejected.before);assert.equal(rejected.localHistory.undo.length, 0);
  assert.equal(rejected.owner.definition.isCurrent(rejected.definition), false);
});

test('owner preserves real crop/reset policies and Make image hint without image generation or flip mutation', () => {
  const f = mediaFixture(), api = f.engine;
  assert.equal(api.execute(f.token, { kind: 'media-crop' }, f.operation), true);
  assert.equal(api.execute(f.token, { kind: 'media-reset' }, f.operation), true);
  assert.equal(api.execute(f.token, { kind: 'media-flip', axis: 'horizontal' }, f.operation), false);
  assert.deepEqual(api.execute(f.token, { kind: 'make-image' }, f.operation), { accepted: true, ui: { mediaScaleMenuOpen: false } });
  assert.ok(f.events.some(event => event.message === 'Figmig Make image generation is not available in this local viewer yet.'));
  assert.deepEqual(f.snapshot(), f.before);assert.equal(f.localHistory.undo.length, 0);
  assert.equal(f.owner.definition.command(f.definition, { kind: 'definition-submit' }).accepted, true);
  assert.deepEqual(f.env.localStyleNodes('FILL')[0].fills[0], imagePaintForCropReset(imagePaintForScaleMode(f.paint, 'CROP')));
});

test('owner pattern source arms only canonical UI/hint and reports no completed pattern source paint', () => {
  const f = mediaFixture('PATTERN');
  const result = f.engine.execute(f.token, { kind: 'pattern-pick-source' }, f.operation);
  assert.deepEqual(result, { accepted: true, ui: { patternSourcePicking: true } });
  Object.assign(f.customUi, result.ui);assert.equal(f.engine.read(f.token, f.customUi).pattern.sourcePicking, true);
  Object.assign(f.customUi, { patternSourcePicking: false });assert.equal(f.engine.read(f.token, f.customUi).pattern.sourcePicking, false);
  assert.ok(f.events.some(event => event.message === 'Click a canvas layer to choose a pattern source.'));
  assert.deepEqual(f.snapshot(), f.before);assert.equal(f.localHistory.undo.length, 0);
});
