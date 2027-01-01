import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import { createVariableCollectionDefinition, createVariableDefinition } from '../data/variable-lifecycle.js';
import { createVariableResolver } from '../data/variable-resolver.js';
import { applySelectionColorPaintMutation } from './selection-color-edit-utils.js';
import { colorStylePaintsAfterAction } from './color-style-editor.js';
import { paintColorVariableId, paintWithoutColorVariableBinding } from '../data/paint-variable-bindings.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { nodeWithDetachedPaintStyle } from './paint-style-binding-utils.js';
const source = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
// Exact active ordinary/draft functions only; no retired palette mutation oracle.
const runtime = [
  'patchPaintAuxiliaryRecord',
  'styleVariableCreateCollectionRows',
  'styleVariableCreateScope',
  'styleVariableCreateSourceNode',
  'refreshStyleVariableCreateScope',
  'openStyleVariableCreateDialog',
  'setStyleVariableCreateTab',
  'commitStyleVariableCreateTargets',
  'commitStyleVariableCreateDialog',
  'updateStyleVariableCreatePaint',
  'styleVariableCreateFieldIsValid',
  'commitStyleVariableCreatePaintField',
  'commitStyleVariableCreateValueField',
  'selectionColorScopeIsCurrent',
  'commitInspectorSelectionMutation',
  'paintStylePatch',
  'styleRefForNode',
  'colorPickerCollectionIsSupported',
  'colorPickerCollectionPaint',
  'colorPickerControlIsCurrent',
]
  .map(name => viewerFunctionSource(source, name)).join('\n');
const green = { type: 'SOLID', color: 'rgba(0, 255, 0, 1)', opacity: 1, visible: true, blendMode: 'NORMAL' };
const rgba = (p) => `rgba(${p.r}, ${p.g}, ${p.b}, ${p.a})`;
const parts = (c) => {
  if (c[0] === '#') return { r: parseInt(c.slice(1, 3), 16), g: parseInt(c.slice(3, 5), 16), b: parseInt(c.slice(5, 7), 16), a: 1 };
  const [r, g, b, a = 1] = c.match(/[\d.]+/g).map(Number); return { r, g, b, a };
};

test('opening or retaining a picker does not promote the selected branch without a live mutation', () => {
  let visibleQueries = 0;
  const state = { activeColorEditor: { nodeId: 'frame', collection: 'selectionColors', index: 0 } };
  const context = vm.createContext({ state, performance: { now: () => 0 },
    selectedNode: () => ({ id: 'frame', pageId: 'page' }), currentPage: () => ({ id: 'page' }),
    visibleRectForNode: () => { visibleQueries++; return null; } });
  vm.runInContext(viewerFunctionSource(source, 'renderInteractivePaintPreviewNode'), context);
  for (const collection of ['fills', 'strokes', 'selectionColors']) {
    state.activeColorEditor.collection = collection;
    assert.equal(context.renderInteractivePaintPreviewNode({}), '');
  }
  assert.equal(visibleQueries, 0, 'idle open picker never queries or constructs the complete preview branch');
  state.paintMutationPreview = { nodeId: 'frame' };
  context.renderInteractivePaintPreviewNode({});
  assert.equal(visibleQueries, 1, 'a pending committed paint still owns its preview');
  state.paintMutationPreview = null;
  state.colorPickerDrag = { pointerId: 1 };
  context.renderInteractivePaintPreviewNode({});
  assert.equal(visibleQueries, 2, 'active picker drag still reaches preview rendering');
  state.colorPickerDrag = null;
  state.numericScrub = { target: { dataset: { designAction: 'paint-opacity' } } };
  context.renderInteractivePaintPreviewNode({});
  assert.equal(visibleQueries, 3, 'opacity scrubbing retains its live owner');
});

// This isolated ordinary-function fixture supplies history/mirror ports. It is
// not proof of the current palette installer, mounted UI, native ACK or realtime.
function fixture(collection = 'fills', paintIndex = 0) {
  const fields = [];
  const nodes = new Map([
    ['root', { id: 'root', pageId: 'page', fills: [{ ...green, color: '#FFFFFF' }], width: 600 }],
    ['a', { id: 'a', pageId: 'page', width: 14.28571, fills: [{ ...green }], strokes: [{ ...green }], customMetadata: { intact: true } }],
    ['b', { id: 'b', pageId: 'page', width: 21.95, fills: [{ ...green }], strokes: [{ ...green }] }],
  ]);
  const local = { id: 'c', pageId: 'page', width: 1.23456, fills: [{ ...green }], strokes: [{ ...green }], type: 'RECTANGLE' };
  const state = { pageId: 'page', localObjects: [local], activeColorEditor: { collection, index: paintIndex },
    inspectorMutationPreview: { historyCaptured: true } };
  const localObject = (id) => state.localObjects.find((n) => n.id === id);
  const entries = [['document', 'a'], ['document', 'b'], ['local', 'c']].map(([owner, id]) => {
    const record = owner === 'local' ? localObject(id) : nodes.get(id);
    return { owner, sourceId: id, pageId: 'page', key: `${owner}:${id}`, record, inspectorNode: record };
  });
  let selection = { entries, primary: entries[0] };
  let variableState = { collections: [], variables: [] }, canMutate = true, selectionKey = 'root';
  const calls = { history: [], mirrors: [], renders: 0, definitionMirrors: [], flyouts: 0 };
  const snapshot = () => structuredClone({ nodes: [...nodes.values()], locals: state.localObjects, variables: variableState });
  const undo = () => {
    const before = calls.history.pop(); nodes.clear(); for (const node of before.nodes) nodes.set(node.id, node);
    state.localObjects = before.locals; variableState = before.variables;
  };
  const context = vm.createContext({
    state, paintAuxiliaryRecordVersions: new WeakMap(), nodeById: nodes, createVariableDefinition, createVariableCollectionDefinition, createVariableResolver,
    applySelectionColorPaintMutation, colorStylePaintsAfterAction, paintColorVariableId, paintWithoutColorVariableBinding, nodeWithDetachedPaintStyle,
    variableCollectionRows: () => variableState.collections,
    variableManagerCollectionIsWritable: (c) => c.id !== 'unassigned' && c.remote !== true,
    variableDefinitionStateForStorage: () => structuredClone(variableState),
    replaceVariableDefinitionState: (next, options) => { assert.equal(options.mirrorRealtime, false); variableState = structuredClone(next); },
    nextLocalVariableCollectionId: () => 'created-collection', nextLocalVariableModeId: () => 'created-mode',
    nextLocalVariableId: () => 'created-variable', nextVariablesManagerCollectionName: (s) => s,
    variableById: new Map(), variableResolver: createVariableResolver({}),
    activeVariableModesForNode: (n) => n.variableModes || {},
    viewerSessionAllowsMutation: () => canMutate, selectionColorSelectionKey: () => selectionKey,
    localObjectForId: localObject, inspectorNodeForLocalObject: (n) => n,
    nodeEffectivelyLocked: (n) => !!n.locked, localObjectEffectivelyLocked: (n) => !!n.locked,
    selectedInspectorSelectionModel: () => selection,
    clonePaint: structuredClone, clonePaintList: structuredClone, cloneNodeRecord: structuredClone,
    readPaintCollection: (n, c) => structuredClone(n[c] || []),
    documentRecordsEquivalent: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    paintDisplayColor: (p) => p.color,
    paintCssColorWithOpacity: (p) => { const c = parts(p.color); c.a *= p.opacity ?? 1; return rgba(c); },
    rgbaParts: parts, rgbaFromParts: rgba,
    defaultPaintForType: (_t, p) => ({ ...p, type: 'SOLID' }),
    createLocalStyleNode: (_kind, name) => ({ id: 'created-style', key: 'created-style', version: 'local:1', styleType: 'FILL', name, pageId: null }),
    syncStyleNodeRecord: (n) => nodes.set(n.id, n), syncNodeRecord: (id, n) => nodes.set(id, n),
    selectedNode: () => nodes.get('root'), currentPage: () => ({ id: 'page' }), pageBounds: () => ({ x: 0, y: 0, width: 600, height: 100 }),
    pushLocalHistorySnapshot: () => calls.history.push(snapshot()),
    withLocalHistorySuppressed: (f) => f(), withRealtimeNodeMirrorSuppressed: (f) => f(),
    // The legacy local bridge only receives paint changes; geometry is not projected.
    localObjectFromInspectorPaintDraft: (current, draft, previous) => {
      const next = { ...current };
      for (const key of ['fills', 'strokes', 'fillStyleRef', 'fillStyleName', 'strokeStyleRef', 'strokeStyleName']) {
        if (JSON.stringify(draft[key]) !== JSON.stringify(previous[key])) next[key] = structuredClone(draft[key]);
      }
      return next;
    },
    replaceLocalObjectsState: (objects) => { state.localObjects = objects; },
    mirrorNodeMutationBatchToRealtime: (records) => { calls.mirrors.push(structuredClone(records));
      if (records.some((r) => r.nodeId === 'created-style')) assert.ok(nodes.get('a')[collection === 'strokes' ? 'strokeStyleRef' : 'fillStyleRef']);
    },
    mirrorVariableDefinitionStateToRealtime: (previous, next) => { calls.definitionMirrors.push({ previous, next });
      assert.equal(nodes.get('a')[collection][paintIndex].colorVariableId, 'created-variable');
      assert.equal(localObject('c')[collection][paintIndex].colorVariableId, 'created-variable');
    },
    clearDerivedNodeCaches() {}, syncSceneMetadata() {}, preserveViewportAfterBoundsOriginShift() {}, persistLocalScene() {},
    renderSidebarPanel() {}, renderInspector() { calls.renders++; }, renderQuickToolbar() {}, renderCanvas() {},
    renderDesignFlyouts() { calls.flyouts++; }, finishPaintInspectorPresentationInteraction() {}, flashToolHint() {},
    el: { designFlyoutRoot: { querySelector: (s) => s.includes('aria-invalid') ? fields.find((f) => f.invalid === 'true') : null } }, window: { innerWidth: 1920, innerHeight: 900 },
    utils: { clamp: (v, a, b) => Math.max(a, Math.min(b, v)), parseColorString: (c) => c },
  });
  vm.runInContext(runtime, context);
  const inputStart = source.indexOf('      // Keep valid draft values on input:');
  const inputEnd = source.indexOf('      const shaderSearch =', inputStart);
  assert.ok(inputStart > 0 && inputEnd > inputStart, 'the remaining ordinary creation delegate is present');
  vm.runInContext(`function dispatchDraftInput(event) { ${source.slice(inputStart, inputEnd)} }`, context);
  assert.equal(context.openStyleVariableCreateDialog(collection), true);
  const scope = state.styleVariableCreateDialog.scope;
  return { context, state, scope, entries,
    selectEntries: next => { selection = { entries: next, primary: next[0] }; }, nodes, localObject, calls, snapshot, undo, fields,
    variables: () => variableState, setVariables: (v) => { variableState = v; },
    readOnly: () => { canMutate = false; }, staleSelection: () => { selectionKey = 'different'; } };
}

test('ordinary creation owns only its exact Fill or Stroke slots, default collection/mode and isolated complete undo', () => {
  for (const collection of ['fills', 'strokes']) {
  const f = fixture(collection), before = f.snapshot();
  assert.equal(f.context.commitStyleVariableCreateDialog(), true);
  assert.equal(f.calls.history.length, 1, 'a prior preview must not swallow creation history');
  assert.equal(f.variables().collections[0].name, 'Variable collection');
  assert.equal(f.variables().collections[0].modes[0].name, 'Mode 1');
  assert.deepEqual([...f.variables().variables[0].scopes], ['ALL_SCOPES']);
  for (const record of [f.nodes.get('a'), f.nodes.get('b'), f.localObject('c')]) assert.equal(record[collection][0].colorVariableId, 'created-variable');
  const other = collection === 'fills' ? 'strokes' : 'fills';
  for (const id of ['a', 'b']) assert.deepEqual(f.nodes.get(id)[other], before.nodes.find(node => node.id === id)[other]);
  assert.deepEqual(f.localObject('c')[other], before.locals[0][other]);
  assert.equal(f.localObject('c').width, 1.23456);
  assert.deepEqual(f.nodes.get('root'), before.nodes[0]);
  assert.equal(f.state.styleVariableCreateDialog, null);
  assert.equal(f.state.activeColorEditor.collection, collection);
  assert.equal(f.context.selectionColorScopeIsCurrent(f.scope), true);
  f.undo(); assert.deepEqual(f.snapshot(), before);
  }
});

test('style creation applies the full first-consumer stack and commits definition with consumers', () => {
  const f = fixture(), before = f.snapshot();
  f.context.setStyleVariableCreateTab('style');
  f.state.styleVariableCreateDialog.stylePaints.push({ ...green, color: '#000000', opacity: .2, visible: false });
  assert.equal(f.context.commitStyleVariableCreateDialog(), true);
  assert.equal(f.nodes.get('created-style').name, 'Style');
  assert.equal(f.nodes.get('a').fills.length, 2);
  assert.deepEqual(f.nodes.get('a').strokes, before.nodes.find(node => node.id === 'a').strokes, 'ordinary Fill creation leaves Stroke intact');
  assert.equal(f.nodes.get('b').fills[1].visible, false);
  assert.equal(f.localObject('c').fillStyleName, 'Style');
  assert.equal(f.calls.mirrors.length, 1);
  assert.equal(f.calls.mirrors[0][0].nodeId, 'created-style');
  assert.equal(f.state.activeColorEditor, null);
  assert.equal(f.calls.history.length, 1); f.undo(); assert.deepEqual(f.snapshot(), before);
});

test('Add and Remove are live structural transactions; draft color never leaks into those transactions', () => {
  const f = fixture(); f.context.setStyleVariableCreateTab('style');
  f.context.updateStyleVariableCreatePaint('color', 0, 'FF8800');
  assert.equal(f.calls.history.length, 0);
  assert.equal(f.nodes.get('a').fills[0].color, green.color);
  f.context.updateStyleVariableCreatePaint('add');
  assert.equal(f.calls.history.length, 1);
  assert.equal(f.nodes.get('a').fills[0].color, green.color);
  assert.equal(f.nodes.get('a').fills[1].color, 'rgba(0, 0, 0, 1)');
  assert.equal(f.nodes.get('a').fills[1].opacity, .2);
  assert.equal(f.state.styleVariableCreateDialog.stylePaints[0].color, 'rgba(255, 136, 0, 1)');
  assert.equal(f.context.selectionColorScopeIsCurrent(f.scope), true);
  f.context.updateStyleVariableCreatePaint('remove', 1);
  assert.equal(f.nodes.get('a').fills.length, 1);
  assert.equal(f.calls.history.length, 2);
});

test('tab changes discard metadata and value drafts and re-read the authored source', () => {
  const f = fixture(); f.state.styleVariableCreateDialog.name = 'Variable draft';
  f.context.setStyleVariableCreateTab('style'); assert.equal(f.state.styleVariableCreateDialog.name, '');
  f.context.updateStyleVariableCreatePaint('color', 0, 'FF8800');
  f.state.styleVariableCreateDialog.name = 'Style draft';
  f.context.setStyleVariableCreateTab('variable'); assert.equal(f.state.styleVariableCreateDialog.name, 'Color');
  assert.equal(f.state.styleVariableCreateDialog.sourceColor, green.color);
  assert.equal(f.calls.history.length, 0);
});

test('creating a variable stores effective alpha exactly once', () => {
  const f = fixture(); const draft = f.state.styleVariableCreateDialog;
  draft.sourceColor = 'rgba(0, 0, 0, 0.2)';
  for (const node of [f.nodes.get('a'), f.nodes.get('b'), f.localObject('c')]) node.fills[0].opacity = .2;
  f.context.refreshStyleVariableCreateScope(draft.scope);
  assert.equal(f.context.commitStyleVariableCreateDialog(), true);
  const resolver = createVariableResolver({ variableCollections: f.variables().collections, variables: f.variables().variables });
  assert.equal(parts(resolver.resolveColor('created-variable')).a, .2);
  assert.equal(f.nodes.get('a').fills[0].opacity, 1);
});

test('stale selection, foreign record, deletion, locks and read-only reject the whole creation before history/definition', () => {
  for (const invalidate of [(f) => f.readOnly(), (f) => f.staleSelection(), (f) => f.nodes.get('b').width++,
    (f) => f.nodes.get('b').locked = true, (f) => f.nodes.delete('b'), (f) => f.localObject('c').locked = true]) {
    const f = fixture(); invalidate(f); const before = f.snapshot();
    assert.equal(f.context.commitStyleVariableCreateDialog(), false);
    assert.equal(f.calls.history.length, 0); assert.deepEqual(f.snapshot(), before);
  }
});

test('writable collection identity/order survives duplicate names and dot-prefixed names', () => {
  const f = fixture(); const col = (id, name, extra = {}) => ({ id, name, modes: [{ id: id + '-mode', name: 'Mode 1' }], ...extra });
  f.setVariables({ variables: [], collections: [col('a', 'Collection'), col('b', 'Collection'), col('c', '.Palette'),
    col('d', 'Remote', { remote: true }), col('e', 'Catalog', { catalogOnly: true }), col('f', 'Deleted', { isSoftDeleted: true })] });
  assert.deepEqual(Array.from(f.context.styleVariableCreateCollectionRows(), (c) => c.id), ['a', 'b', 'c']);
});

test('deleted/foreign selected collection and invalid alias cannot fall back to a fresh collection', () => {
  for (const mutate of [(d) => d.collectionId = 'removed', (d) => d.aliasVariableId = 'missing']) {
    const f = fixture(); mutate(f.state.styleVariableCreateDialog); const before = f.snapshot();
    assert.equal(f.context.commitStyleVariableCreateDialog(), false);
    assert.equal(f.calls.history.length, 0); assert.deepEqual(f.snapshot(), before);
  }
});

test('unresolved style paint alias rejects every consumer without creating an orphan definition', () => {
  const f = fixture(); f.context.setStyleVariableCreateTab('style');
  f.state.styleVariableCreateDialog.stylePaints[0].colorVariableId = 'missing';
  const before = f.snapshot(); assert.equal(f.context.commitStyleVariableCreateDialog(), false);
  assert.equal(f.calls.history.length, 0); assert.deepEqual(f.snapshot(), before);
});

test('ordinary single-layer scope uses its exact paint index; virtual selection cannot create', () => {
  const f = fixture();
  f.selectEntries([f.entries[0]]);
  assert.deepEqual(structuredClone(f.context.styleVariableCreateScope('strokes', 0).usages), [
    { owner: 'document', nodeId: 'a', collection: 'strokes', paintIndex: 0 },
  ]);
  f.nodes.get('a').fills.push({ ...green, color: '#13579B', custom: { sourceIndex: 1 } });
  const exact = f.context.styleVariableCreateScope('fills', 1);
  assert.deepEqual(structuredClone(exact.usages), [{ owner: 'document', nodeId: 'a', collection: 'fills', paintIndex: 1 }]);
  assert.equal(exact.expected.get('document:a'), JSON.stringify(f.nodes.get('a')));
  assert.equal(f.context.styleVariableCreateScope('fills', 5), null);
  f.entries[0].layerVirtual = true;
  assert.equal(f.context.styleVariableCreateScope('fills', 0), null);
});


test('nested draft picker reads the captured creation paint and rejects disconnected or stale controls', () => {
  const f = fixture(); f.context.setStyleVariableCreateTab('style');
  for (const collection of ['fills', 'strokes', 'effects', 'styleVariableDraft', 'drawColor',
    'designPencilStrokes', 'pageBackground', 'layoutGrids', 'gradientStopColor']) {
    assert.equal(f.context.colorPickerCollectionIsSupported(collection), true, collection);
  }
  for (const collection of ['selectionColors', 'unsupported']) {
    assert.equal(f.context.colorPickerCollectionIsSupported(collection), false, collection);
    assert.equal(f.context.colorPickerControlIsCurrent({ isConnected: true, dataset: { designCollection: collection } }), false);
    assert.equal(f.context.colorPickerCollectionPaint(collection, 0, { [collection]: [{ ...green }] }), null);
  }
  assert.equal(f.context.colorPickerControlIsCurrent({ dataset: { designCollection: 'fills' } }), true);
  for (const dataset of [{}, { designCollection: '' }]) {
    assert.equal(f.context.colorPickerControlIsCurrent({ dataset, isConnected: false }), true, 'ordinary missing/empty collection retains Fill behavior');
  }
  assert.equal(f.context.colorPickerCollectionPaint('fills', 0, f.nodes.get('a')), f.nodes.get('a').fills[0]);
  f.state.styleVariableCreateDialog.stylePaintIndex = 0;
  const current = f.context.colorPickerCollectionPaint('styleVariableDraft', 0);
  assert.equal(current.color, green.color);
  assert.equal(f.context.colorPickerCollectionPaint('styleVariableDraft', 1), null);
  const control = { isConnected: true, dataset: { designCollection: 'styleVariableDraft' },
    closest: () => ({ dataset: { styleVariableDraftScope: f.state.styleVariableCreateDialog.scope.key } }) };
  assert.equal(f.context.colorPickerControlIsCurrent(control), true);
  control.isConnected = false;
  assert.equal(f.context.colorPickerControlIsCurrent(control), false);
  control.isConnected = true; f.nodes.get('b').width++;
  assert.equal(f.context.colorPickerCollectionPaint('styleVariableDraft', 0), null);
  assert.equal(f.context.colorPickerControlIsCurrent(control), false);
});


test('visibility and opacity inside creation remain drafts until Create, matching native cancellation', () => {
  const f = fixture(); f.context.setStyleVariableCreateTab('style'); const before = f.snapshot();
  assert.equal(f.context.updateStyleVariableCreatePaint('toggle', 0, false), true);
  assert.equal(f.context.updateStyleVariableCreatePaint('opacity', 0, '20'), true);
  assert.equal(f.state.styleVariableCreateDialog.stylePaints[0].visible, false);
  assert.equal(f.state.styleVariableCreateDialog.stylePaints[0].opacity, .2);
  assert.equal(f.calls.history.length, 0); assert.deepEqual(f.snapshot(), before);
});

function draftField(f, type, value, style = false) {
  const field = { value, isConnected: true, dataset: style
    ? { styleVariableCreatePaintField: type, styleVariableCreatePaintIndex: '0' }
    : { styleVariableCreateValue: type },
    setAttribute(name, value) { if (name === 'aria-invalid') this.invalid = value; },
    focus() { this.focused = true; },
    closest(selector) { return selector === (style ? '[data-style-variable-create-paint-field]' : '[data-style-variable-create-value]') ? this : null; },
  };
  f.fields.push(field); return field;
}

test('input followed directly by Create publishes variable color and alpha without waiting for blur', () => {
  const f = fixture(), before = f.snapshot(), rendered = f.calls.flyouts;
  for (const [type, value] of [['color', '123456'], ['opacity', '20']]) {
    f.context.dispatchDraftInput({ target: draftField(f, type, value) });
  }
  assert.equal(f.calls.flyouts, rendered, 'typing does not replace the active field');
  assert.deepEqual(f.snapshot(), before, 'draft typing cannot mutate consumers');
  assert.equal(f.context.commitStyleVariableCreateDialog(), true);
  const resolver = createVariableResolver({ variableCollections: f.variables().collections, variables: f.variables().variables });
  assert.deepEqual(parts(resolver.resolveColor('created-variable')), { r: 18, g: 52, b: 86, a: .2 });
  assert.equal(f.calls.history.length, 1); f.undo(); assert.deepEqual(f.snapshot(), before);
});

test('Style draft color and opacity also survive direct Create without extra history or renders', () => {
  const f = fixture(); f.context.setStyleVariableCreateTab('style');
  const before = f.snapshot(), rendered = f.calls.flyouts;
  for (const [type, value] of [['color', '123456'], ['opacity', '20']]) {
    f.context.dispatchDraftInput({ target: draftField(f, type, value, true) });
  }
  assert.equal(f.calls.flyouts, rendered); assert.deepEqual(f.snapshot(), before);
  assert.equal(f.context.commitStyleVariableCreateDialog(), true);
  assert.equal(f.nodes.get('created-style').fills[0].color, 'rgba(18, 52, 86, 1)');
  assert.equal(f.nodes.get('created-style').fills[0].opacity, .2);
  assert.equal(f.calls.history.length, 1); f.undo(); assert.deepEqual(f.snapshot(), before);
});

test('partial/invalid fields cannot silently publish a previous valid value; correction unblocks Create', () => {
  for (const style of [false, true]) for (const [type, value, corrected] of [['color', '12X', '123456'], ['opacity', '2x', '25'], ['opacity', '', '25']]) {
    const f = fixture(); if (style) f.context.setStyleVariableCreateTab('style');
    const before = f.snapshot(), field = draftField(f, type, value, style);
    f.context.dispatchDraftInput({ target: field });
    assert.equal(f.context.commitStyleVariableCreateDialog(), false);
    assert.equal(field.focused, true); assert.equal(f.calls.history.length, 0); assert.deepEqual(f.snapshot(), before);
    field.value = corrected; f.context.dispatchDraftInput({ target: field });
    assert.equal(f.context.commitStyleVariableCreateDialog(), true);
  }
});

test('stale or disconnected creation inputs do not update drafts', () => {
  for (const style of [false, true]) for (const disconnect of [false, true]) {
    const f = fixture(); if (style) f.context.setStyleVariableCreateTab('style');
    const field = draftField(f, 'opacity', '20', style), draft = JSON.stringify(f.state.styleVariableCreateDialog);
    if (disconnect) field.isConnected = false; else f.staleSelection();
    f.context.dispatchDraftInput({ target: field });
    assert.equal(JSON.stringify(f.state.styleVariableCreateDialog), draft);
  }
});
