import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { parseAst } from 'rolldown/parseAst';
import { createInspectorAppearanceTransaction } from './inspector-appearance-transaction.js';
import { createInspectorAppearanceCapture } from './inspector-appearance-capture.js';
import { createInspectorAppearanceNativeCommands } from './inspector-appearance-native-commands.js';
import { createInspectorAppearanceCommandExecutor } from './inspector-appearance-command-executor.js';
import { createInspectorAppearanceRecordPlan } from './inspector-appearance-record-plan.js';
import { createInspectorAppearanceLocalRecord } from './inspector-appearance-local-record.js';
import { createInspectorAppearancePresentation } from './inspector-appearance-presentation.js';
import { createInspectorAppearanceVisibilityCatalog } from './inspector-appearance-visibility-catalog.js';
import { createInspectorRecordHistory } from './inspector-record-history.js';
import { createInspectorSessionCoordinator } from './inspector-session-coordinator.js';
import { createLocalObjectRecordUtils } from './local-object-record-utils.js';
import { buildMixedInspectorSelectionAggregate } from './mixed-inspector-selection-utils.js';
import { mixedTextSelectionNodes } from './mixed-text-inspector.js';
import { decodedCornerRadiiValues } from './corner-smoothing-geometry.js';
import { APPEARANCE_BLEND_MODE_GROUPS } from './inspector-options-data.js';
import { planInspectorRecords } from './inspector-record-plan.js';
import { planImmediateLocalObjectBranchRecords } from '../state/immediate-local-presentation.js';
import { resolveActiveVariableModes, resolveInheritedVariableModes } from '../data/variable-mode-resolution.js';
import { resolveVariableBoundNode, variableBindingScalar } from '../data/variable-consumption.js';
import { nodeWithVariableAliasBindings, variableBindingAliasIdForField } from '../data/variable-binding-records.js';
import { paintColorVariableId } from '../data/paint-variable-bindings.js';
import { createVariableResolver } from '../data/variable-resolver.js';
import { variableDefinitionAvailableForBinding } from '../data/variable-lifecycle.js';
import { variableModeEntriesWithOverride, variableModeOverrideRequiresAutoLayoutReflow } from './variable-mode-override.js';
import { createSceneHierarchyModel, createLiveSceneHierarchyView, sceneNodeKey } from './scene-hierarchy-model.js';
import { computeAutoLayoutReflow, resolveAutoLayoutSpec } from './auto-layout-reflow-utils.js';
import { explicitAutoLayoutMode } from './auto-layout-child-utils.js';
import { inferLegacyAutoLayoutAlignment } from './auto-layout-alignment-utils.js';
import { applyTypographyDraftToLocalTextRecord } from './typography-mutation-utils.js';

import { createInstalledAppearanceHarness as harness, installedNative as native, installedRegistration as registered, copy, binding } from './inspector-appearance-native-test-support.mjs';
const noop = () => {};
test('installed Blend catalog object values reach both acceptance and native plan; one acknowledged complete record is recorded', () => {
  const h = harness(), original = copy(h.documents.get('shape')), op = h.operation();
  const token = h.owner.beginBlend(op);
  assert.ok(token);
  assert.equal(h.owner.chooseBlend(token, 'MULTIPLY', op), true);
  assert.equal(h.owner.result(token).status, 'committed');
  assert.deepEqual(h.documents.get('shape'), { ...original, blendMode: 'MULTIPLY', blendModeApplied: true });
  assert.equal(h.localHistory.undo.length, 1);
  assert.deepEqual(h.localHistory.undo[0].changes[0].before, original);
  assert.deepEqual(h.localHistory.undo[0].changes[0].after, h.documents.get('shape'));
  assert.equal(h.owner.beginBlend({ ...op, pageRevision: 0 }), null);
});

test('installed detach is authorized before writing and remains successful after its own binding control disappears', () => {
  const h = harness({ bound: true }), before = copy(h.documents.get('shape'));
  assert.equal(h.env.inspectorAppearanceNativeCommandAllowed({ kind: 'detach-variable', target: 'opacity' }), true);
  assert.equal(h.execute({ kind: 'detach-variable', property: 'opacity' }), true);
  assert.equal(h.env.inspectorAppearanceNativeCommandAllowed({ kind: 'detach-variable', target: 'opacity' }), false);
  assert.equal(h.documents.get('shape').opacity, 0.25);
  assert.equal(Object.hasOwn(h.documents.get('shape'), 'variableBindings'), false);
  assert.equal(h.localHistory.undo.length, 1);
  assert.deepEqual(h.localHistory.undo[0].changes[0].before, before);
  assert.equal(h.execute({ kind: 'detach-variable', property: 'opacity' }), false);
  assert.equal(h.localHistory.undo.length, 1);
});

test('installed first mode uses the main-menu capability; removing the final row still commits INHERIT', () => {
  const h = harness({ bound: true });
  assert.equal(h.env.readInspectorAppearancePresentation().modeRows.length, 0);
  assert.equal(h.execute({ kind: 'variable-mode', collectionId: 'theme', modeId: 'dark' }), true);
  assert.deepEqual(h.documents.get('shape').variableModeBySet, [{ setId: 'theme', modeId: 'dark' }]);
  assert.equal(h.localHistory.undo.length, 1);
  assert.equal(h.execute({ kind: 'variable-mode', collectionId: 'theme', modeId: 'INHERIT' }), true);
  assert.deepEqual(h.documents.get('shape').variableModeBySet, []);
  assert.equal(h.env.readInspectorAppearancePresentation().modeRows.length, 0);
  assert.equal(h.localHistory.undo.length, 2);
  assert.equal(h.execute({ kind: 'variable-mode', collectionId: 'foreign', modeId: 'dark' }), false);
});

test('ordinary Boolean mode persists only the override while Appearance projects the same resolved visibility as native rendering', () => {
  const h = harness(), { env } = h;
  const values = [
    { id: 'boolean-source', name: 'Visibility', collectionId: 'theme', resolvedType: 'BOOLEAN', values: [
      { modeId: 'light', value: { boolValue: false } }, { modeId: 'dark', value: { boolValue: true } },
    ] },
    { id: 'boolean-alias', name: 'Alias', collectionId: 'theme', resolvedType: 'BOOLEAN', values: [
      { modeId: 'light', value: { type: 'ALIAS', aliasId: 'boolean-source' } },
      { modeId: 'dark', value: { type: 'ALIAS', aliasId: 'boolean-source' } },
    ] },
  ];
  for (const value of values) env.variableById.set(value.id, value);
  env.variableResolver = createVariableResolver({ variables: values, variableCollections: env.variableCollections });
  env.prototypePlaybackVariableRecord = native('prototypePlaybackVariableRecord', env);
  const original = { ...h.documents.get('shape'), visible: false,
    variableBindings: [binding('VISIBLE', 'boolean-alias')] };
  h.documents.set(original.id, original);
  assert.equal(env.readInspectorAppearancePresentation().visibility.checked, true);
  assert.equal(h.execute({ kind: 'variable-mode', collectionId: 'theme', modeId: 'dark' }), true);
  const stored = h.documents.get(original.id);
  assert.deepEqual(stored, { ...original, variableModeBySet: [{ setId: 'theme', modeId: 'dark' }] },
    'An ordinary mode command must not materialize resolved appearance into its persisted record');
  const nativeRendered = env.resolveNodeVariablePaints(stored);
  assert.equal(nativeRendered.visible, true, 'The real alias resolver supplies the native render projection');
  const view = env.readInspectorAppearancePresentation();
  assert.equal(view.visibility.visible, nativeRendered.visible);
  assert.equal(view.visibility.checked, false);
  assert.match(view.visibility.label, /^Hide/);
  assert.equal(view.visibility.binding.id, 'boolean-alias');
  assert.equal(env.inspectorAppearanceProjectTarget('document', stored), stored,
    'Capture and mutation projection retain the exact canonical source');
  assert.deepEqual(h.localHistory.undo[0].changes[0].after, stored);
  assert.equal(stored.visible, false, 'Reading the resolved UI does not rewrite canonical visibility');
});

for (const collision of [false, true]) {
  test(`installed local child Appearance reads its local parent modes${collision ? ' despite a colliding document parent ID' : ''}`, () => {
    const h = harness({ local: true }), { env } = h;
    const parent = env.normalizeLocalObjectRecord({ id: 'parent', pageId: h.state.pageId, kind: 'frame',
      x: 0, y: 0, width: 200, height: 120,
      variableModeBySet: [{ setId: 'theme', modeId: 'dark' }] });
    const child = env.normalizeLocalObjectRecord({ id: 'local', pageId: h.state.pageId, kind: 'rectangle',
      parentId: parent.id, parentOwner: 'local', x: 10, y: 20, width: 60, height: 30, visible: false, opacity: 0.9,
      variableBindings: [binding('VISIBLE', 'visible'), binding('OPACITY', 'opacity')] });
    h.state.localObjects = [parent, child];
    if (collision) h.documents.set(parent.id, { id: parent.id, pageId: h.state.pageId, type: 'FRAME',
      variableModeBySet: [{ setId: 'theme', modeId: 'light' }] });
    const values = [
      { id: 'visible', name: 'Visibility', collectionId: 'theme', resolvedType: 'BOOLEAN', values: [
        { modeId: 'light', value: { boolValue: false } }, { modeId: 'dark', value: { boolValue: true } },
      ] },
      { id: 'opacity', name: 'Opacity', collectionId: 'theme', resolvedType: 'FLOAT', values: [
        { modeId: 'light', value: { numberValue: 0.25 } }, { modeId: 'dark', value: { numberValue: 0.75 } },
      ] },
    ];
    for (const value of values) env.variableById.set(value.id, value);
    env.variableResolver = createVariableResolver({ variables: values, variableCollections: env.variableCollections });
    env.prototypePlaybackVariableRecord = native('prototypePlaybackVariableRecord', env);
    env.currentPageMixedHierarchy = () => createLiveSceneHierarchyView(createSceneHierarchyModel({
      pageId: h.state.pageId, documentById: h.documents, documentChildrenByParent: new Map(),
      localObjects: h.state.localObjects, rootDocumentIds: [...h.documents.keys()],
    }), (owner, id) => env.readInspectorPositionTarget(owner, id).record);
    const before = copy({ documents: [...h.documents], locals: h.state.localObjects });
    const source = env.readInspectorAppearanceSelection(), view = env.readInspectorAppearancePresentation();
    assert.equal(source.node.visible, true, 'Resolved local visibility inherits the local parent, not the page or document namesake');
    assert.equal(source.node.opacity, 0.75);
    assert.equal(view.visibility.checked, false);
    assert.equal(view.fields.find(field => field.target === 'opacity').value, 75);
    assert.deepEqual(view.modeRows.map(row => ({ modeId: row.modeId, inheritedModeId: row.inheritedModeId,
      explicit: row.explicit, label: row.label })), [
      { modeId: 'dark', inheritedModeId: 'dark', explicit: false, label: 'Auto (Dark)' },
    ]);
    assert.deepEqual({ documents: [...h.documents], locals: h.state.localObjects }, before);
    assert.deepEqual(h.localHistory.undo, []);

    h.state.localObjects = [parent, { ...child, variableModeBySet: [{ setId: 'theme', modeId: 'light' }] }];
    const ownView = env.readInspectorAppearancePresentation();
    assert.equal(ownView.visibility.checked, true);
    assert.equal(ownView.fields.find(field => field.target === 'opacity').value, 25);
    assert.deepEqual(ownView.modeRows.map(row => [row.modeId, row.inheritedModeId, row.explicit, row.label]),
      [['light', 'dark', true, 'Light']], 'The explicit child choice must not replace the Auto inheritance target');
  });
}

test('installed Apply variable/property opens the existing manager and acknowledges its actual destination', () => {
  const h = harness({ type: 'TEXT' });
  assert.equal(h.env.readInspectorAppearancePresentation().applyVariableProperty, true);
  assert.equal(h.execute({ kind: 'apply-variable-property' }), true);
  assert.equal(h.state.variablesManagerOpen, true);
  assert.deepEqual(h.events, [['manager']]);
  h.state.variablesManagerOpen = false;
  h.env.openVariablesManager = noop;
  assert.equal(h.execute({ kind: 'apply-variable-property' }), false, 'void manager invocation alone is not success');
});

test('installed opacity preparation precedes writes; repeated previews keep one complete history pair and terminal acknowledgement', () => {
  const h = harness(), original = copy(h.documents.get('shape')), op = h.operation();
  const token = h.owner.begin('opacity', 'input', op);
  assert.ok(token);
  assert.equal(h.owner.preview(token, { kind: 'value', value: 40 }, op), true);
  assert.equal(h.owner.preview(token, { kind: 'value', value: 60 }, op), true);
  assert.equal(h.localHistory.undo.length, 1);
  assert.equal(h.state.inspectorMutationPreview.appearanceProperty, 'opacity');
  assert.ok(h.events.findIndex(event => event[0] === 'opacity-render') < h.events.findIndex(event => event[0] === 'install'));
  assert.deepEqual(h.events.filter(event => event[0] === 'opacity-source').map(event => event[2]), [0.4, 0.6]);
  assert.equal(h.owner.finish(token, 'commit', op), true);
  assert.equal(h.owner.result(token).status, 'committed');
  assert.deepEqual(h.localHistory.undo[0].changes[0].before, original);
  assert.deepEqual(h.localHistory.undo[0].changes[0].after, h.documents.get('shape'));
  assert.equal(h.events.filter(event => event[0] === 'persist').length, 1);
  assert.equal(h.env.inspectorAppearanceInteractionId, null);
});

test('actual local normalizer/Appearance overlay and mixed sink retain both full records on cancel', () => {
  for (const options of [{ local: true }, { mixed: true }]) {
    const h = harness(options), before = copy([...h.documents]), locals = copy(h.state.localObjects), op = h.operation();
    const token = h.owner.begin('opacity', 'range', op);
    assert.ok(token);
    assert.equal(h.owner.preview(token, { kind: 'value', value: 35 }, op), true);
    assert.equal(h.state.localObjects[0].opacity, 0.35);
    if (options.mixed) assert.equal(h.documents.get('shape').opacity, 0.35);
    assert.equal(h.localHistory.undo.length, 1);
    assert.equal(h.owner.finish(token, 'cancel', op), true);
    assert.equal(h.owner.result(token).status, 'cancelled');
    assert.deepEqual([...h.documents], before);
    assert.deepEqual(h.state.localObjects, locals);
    assert.equal(h.localHistory.undo.length, 0);
    assert.equal(h.env.inspectorPositionRollbackDepth, 0);
  }
});

test('installed current context retires page-revision, actor ABA and same-context source replacement without rolling replacements back', () => {
  for (const change of [noop, h => { h.env.pageSwitchSettleToken++; }, h => { h.actor('other');h.owner.reconcile();h.actor('actor-a'); }]) {
    const h = harness(), op = h.operation(), token = h.owner.begin('opacity', 'input', op);
    assert.equal(h.owner.preview(token, { kind: 'value', value: 30 }, op), true);
    const replacement = { ...h.documents.get('shape'), opacity: 0.9, custom: { replacement: true } };
    h.documents.set('shape', replacement);change(h);
    assert.equal(h.owner.finish(token, 'commit', op), false);
    assert.equal(h.documents.get('shape'), replacement);
    assert.equal(h.events.some(event => event[0] === 'persist'), false);
  }
});

test('publication reentry cannot overwrite a replacement, clear its preview, persist or claim successful completion', () => {
  const h = harness(), op = h.operation(), token = h.owner.begin('opacity', 'input', op);
  const replacement = { ...h.documents.get('shape'), opacity: 0.9, custom: { remote: true } };
  h.onPublication(kind => {
    if (kind !== 'context') return;
    h.documents.set('shape', replacement);h.actor('other');
    h.state.inspectorMutationPreview = { kind: 'appearance', interactionId: 'newer' };
    h.state.inspectorMultiSelectionMutationPreview = { interactionId: 'newer' };
  });
  assert.equal(h.owner.preview(token, { kind: 'value', value: 30 }, op), false);
  assert.equal(h.owner.finish(token, 'commit', op), false);
  assert.equal(h.documents.get('shape'), replacement);
  assert.equal(h.state.inspectorMutationPreview.interactionId, 'newer');
  assert.equal(h.state.inspectorMultiSelectionMutationPreview.interactionId, 'newer');
  assert.equal(h.events.some(event => ['persist', 'publication', 'opacity-source', 'release'].includes(event[0])), false);
});

test('readonly/locked source rejects before capture history or manager side effects; untouched field releases without history', () => {
  const h = harness({ type: 'TEXT' });h.editable(false);
  assert.equal(h.owner.begin('opacity', 'input', h.operation()), null);
  assert.equal(h.execute({ kind: 'apply-variable-property' }), false);
  h.editable(true);h.documents.get('shape').locked = true;
  assert.equal(h.owner.begin('opacity', 'input', h.operation()), null);
  h.documents.get('shape').locked = false;
  const op = h.operation(), token = h.owner.begin('opacity', 'input', op);
  assert.ok(token);
  assert.equal(h.owner.finish(token, 'commit', op), false);
  assert.equal(h.owner.result(token).status, 'unchanged');
  assert.deepEqual(h.localHistory.undo, []);assert.deepEqual(h.events, []);
});

function modeHarness({ localParent = false, childFirst = false } = {}) {
  const h = harness({ mode: 'dark' }), { env } = h;
  const parent = { ...h.documents.get('shape'), type: 'FRAME', width: 160, height: 100,
    layoutMode: 'HORIZONTAL', primaryAxisSizingMode: 'FIXED', counterAxisSizingMode: 'FIXED',
    primaryAxisAlignItems: 'MIN', counterAxisAlignItems: 'MIN', itemSpacing: 30,
    variableBindings: [binding('STACK_SPACING', 'gap')] };
  const child = { id: 'child', pageId: parent.pageId, parentId: parent.id, type: 'RECTANGLE',
    x: 10, y: 20, width: 80, height: 20, opacity: 1, cornerRadius: 0, sort_index: 0,
    layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED',
    variableBindings: [binding('WIDTH', 'width')], variableModeBySet: [{ setId: 'theme', modeId: 'dark' }] };
  h.documents.set(parent.id, parent);h.documents.set(child.id, child);
  env.childrenById.set(parent.id, [child.id]);h.state.localObjects = [];
  if (localParent) {
    h.state.localObjects = [env.normalizeLocalObjectRecord({ ...copy(parent), type: undefined, kind: 'frame' })];
    h.documents.set(parent.id, { ...parent, variableModeBySet: [{ setId: 'theme', modeId: 'dark' }], itemSpacing: 99 });
    h.documents.set(child.id, { ...child, parentOwner: 'local' });
  }
  for (const variable of [
    { id: 'gap', name: 'Gap', collectionId: 'theme', resolvedType: 'FLOAT', valuesByMode: { light: 10, dark: 30 } },
    { id: 'width', name: 'Width', collectionId: 'theme', resolvedType: 'FLOAT', valuesByMode: { light: 40, dark: 80 } },
  ]) env.variableById.set(variable.id, variable);
  const keys = [[localParent ? 'local' : 'document', parent.id], ['document', child.id]];
  if (childFirst) keys.reverse();
  h.state.selectedLayerTreeIds = keys.map(([owner, id]) => `${owner}:${id}`);
  env.selectedInspectorSelectionModel = () => {
    const entries = keys.map(([owner, id]) => {
      const record = env.readInspectorPositionTarget(owner, id).record;
      return { owner, sourceId: id, key: `${owner}:${id}`, pageId: parent.pageId,
        record, inspectorNode: env.inspectorAppearanceProjectTarget(owner, record), locked: false };
    });
    return { entries, rootEntries: [entries[0]], primary: entries[0], isMulti: true };
  };
  const model = () => createSceneHierarchyModel({ pageId: parent.pageId, documentById: h.documents,
    documentChildrenByParent: new Map([[parent.pageId, [parent.id]], [parent.id, [child.id]]]),
    localObjects: h.state.localObjects, rootDocumentIds: [parent.id] });
  Object.assign(env, { createLiveSceneHierarchyView, computeAutoLayoutReflow, sceneNodeKey,
    applyTypographyDraftToLocalTextRecord,
    createAutoLayoutReflowHierarchyModel: model,
    autoLayoutInfo: node => resolveAutoLayoutSpec(node, {
      explicitMode: explicitAutoLayoutMode(node), inferLegacyAlignment: inferLegacyAutoLayoutAlignment }),
    nodeEffectivelyVisible: node => node.visible !== false,
  });
  env.currentAutoLayoutReflowHierarchyView = native('currentAutoLayoutReflowHierarchyView', env);
  env.currentPageMixedHierarchy = () => env.currentAutoLayoutReflowHierarchyView(model());
  env.autoLayoutReflowEntriesForDraft = native('autoLayoutReflowEntriesForDraft', env);
  env.localObjectFromInspectorDraft = native('localObjectFromInspectorDraft', env);
  // Reconstruct the installed factory after replacing only its fixture's real
  // hierarchy/solver ports; no mutation or selection command is injected.
  env.inspectorAppearanceCapture = registered('inspectorAppearanceCapture', env);
  env.inspectorAppearanceRecordPlan = registered('inspectorAppearanceRecordPlan', env);
  return { ...h, parent: () => env.readInspectorPositionTarget(localParent ? 'local' : 'document', parent.id).record,
    child: () => h.documents.get(child.id) };
}

for (const localParent of [false, true]) for (const childFirst of [false, true]) {
  test(`installed mixed INHERIT resolves staged ${localParent ? 'local/document colliding IDs' : 'document'} lineage (${childFirst ? 'child first' : 'parent first'})`, () => {
    const h = modeHarness({ localParent, childFirst });
    const other = localParent ? h.documents.get('shape') : null;
    assert.equal(h.execute({ kind: 'variable-mode', collectionId: 'theme', modeId: 'INHERIT' }), true);
    assert.deepEqual(h.parent().variableModeBySet, []);
    assert.deepEqual(h.child().variableModeBySet, []);
    assert.equal(h.parent().itemSpacing, 10);
    assert.equal(h.child().width, 40,
      'Removing both overrides must not persist the old parent dark-mode width');
    assert.equal(h.localHistory.undo.length, 1);
    if (localParent) assert.equal(h.documents.get('shape'), other, 'A colliding document ID is not the local parent');
  });
}

test('installed staged resolver preserves page, off-page source, placed instance and leaf precedence without borrowing colliding locals', () => {
  const h = harness(), { env } = h, page = env.currentPage();
  page.variableModeBySet = [
    { setId: 'theme', modeId: 'page-light' }, { setId: 'density', modeId: 'comfortable' },
    { setId: 'page-only', modeId: 'page-value' },
  ];
  env.pageById.set('library', { id: 'library', variableModeBySet: [{ setId: 'library-only', modeId: 'must-not-leak' }] });
  const nodes = [
    { id: 'master', pageId: 'library', type: 'COMPONENT',
      variableModeBySet: [{ setId: 'theme', modeId: 'master-theme' }] },
    { id: 'master-leaf', pageId: 'library', parentId: 'master', type: 'RECTANGLE',
      variableModeBySet: [{ setId: 'language', modeId: 'english' }] },
    { id: 'placement', pageId: page.id, type: 'FRAME',
      variableModeBySet: [{ setId: 'density', modeId: 'compact' }] },
    { id: 'instance', pageId: page.id, parentId: 'placement', type: 'INSTANCE',
      variableModeBySet: [{ setId: 'theme', modeId: 'instance-dark' }] },
  ];
  h.documents.clear();
  for (const node of nodes) h.documents.set(node.id, node);
  const leaf = { id: 'instance::master-leaf', type: 'RECTANGLE', pageId: page.id,
    originInstanceId: 'instance', sourceNodeId: 'master-leaf',
    variableModeBySet: [{ setId: 'language', modeId: 'portuguese' }] };
  h.state.localObjects = ['instance', 'master', 'master-leaf'].map(id => env.normalizeLocalObjectRecord({
    id, pageId: page.id, kind: 'rectangle', x: 0, y: 0, width: 20, height: 20,
    variableModeBySet: [{ setId: 'theme', modeId: 'wrong-local' }, { setId: 'language', modeId: 'wrong-local' }],
  }));
  const model = createSceneHierarchyModel({ pageId: page.id, documentById: h.documents,
    documentChildrenByParent: new Map([['placement', ['instance']]]),
    localObjects: h.state.localObjects, rootDocumentIds: ['placement'] });
  env.currentPageMixedHierarchy = () => createLiveSceneHierarchyView(model, (owner, id) => env.readInspectorPositionTarget(owner, id).record);
  let resolveInstalledModes;
  registered('inspectorAppearanceCommands', { ...env, createInspectorAppearanceNativeCommands(ports) {
    resolveInstalledModes = ports.resolveActiveModes;
    return createInspectorAppearanceNativeCommands(ports);
  } });
  const before = copy({ documents: [...h.documents], locals: h.state.localObjects });
  const expected = { theme: 'instance-dark', density: 'compact', 'page-only': 'page-value', language: 'portuguese' };
  assert.deepEqual(Object.fromEntries(resolveActiveVariableModes(leaf, env)), expected,
    'The retained native resolver defines the source/instance precedence');
  assert.deepEqual(Object.fromEntries(resolveInstalledModes(leaf)), expected,
    'An unstored materialized leaf is explicitly staged by the installed callback');

  const inheritedLeaf = { ...leaf, variableModeBySet: [] };
  const staged = new Map([
    [`document:${leaf.id}`, inheritedLeaf],
    ['document:instance', { ...h.documents.get('instance'), variableModeBySet: [] }],
  ]);
  assert.deepEqual(Object.fromEntries(resolveInstalledModes(inheritedLeaf, staged)), {
    theme: 'master-theme', density: 'compact', 'page-only': 'page-value', language: 'english',
  }, 'Removing placed overrides falls through to the off-page source lineage');
  staged.set('document:master', { ...h.documents.get('master'), variableModeBySet: [] });
  staged.set('document:placement', { ...h.documents.get('placement'), variableModeBySet: [
    { setId: 'density', modeId: 'DEFAULT' },
  ] });
  assert.deepEqual(Object.fromEntries(resolveInstalledModes(inheritedLeaf, staged)), {
    theme: 'page-light', density: 'comfortable', 'page-only': 'page-value', language: 'english',
  }, 'No remaining override uses the placed page baseline, never the library page or colliding local records');
  assert.deepEqual({ documents: [...h.documents], locals: h.state.localObjects }, before);
});
