import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAst } from 'rolldown/parseAst';
import { installInactiveInspectorPrototypeHarness } from './inspector-session-test-support.mjs';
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
import { DESIGN_SHADER_FILL_PRESETS } from './shader-presets.js';
import { planInspectorRecords } from './inspector-record-plan.js';
import { planImmediateLocalObjectBranchRecords, createImmediateLocalPresentation, IMMEDIATE_LOCAL_PRESENTATION_SURFACES } from '../state/immediate-local-presentation.js';
import { resolveActiveVariableModes, resolveInheritedVariableModes } from '../data/variable-mode-resolution.js';
import { resolveVariableBoundNode, variableBindingScalar } from '../data/variable-consumption.js';
import { nodeWithVariableAliasBindings, variableBindingAliasIdForField } from '../data/variable-binding-records.js';
import { paintColorVariableId } from '../data/paint-variable-bindings.js';
import { createVariableResolver } from '../data/variable-resolver.js';
import { prototypeVariableColor } from './prototype-variable-actions.js';
import { variableDefinitionAvailableForBinding } from '../data/variable-lifecycle.js';
import { variableModeEntriesWithOverride, variableModeOverrideRequiresAutoLayoutReflow } from './variable-mode-override.js';
import { createSceneHierarchyModel, createLiveSceneHierarchyView, sceneNodeKey } from './scene-hierarchy-model.js';
import { computeAutoLayoutReflow, resolveAutoLayoutSpec } from './auto-layout-reflow-utils.js';
import { explicitAutoLayoutMode, resolveAutoLayoutChildContext } from './auto-layout-child-utils.js';
import { resizeAffineRecordDimensions } from './multi-selection-transform-utils.js';
import { inferLegacyAutoLayoutAlignment } from './auto-layout-alignment-utils.js';
import { applyTypographyDraftToLocalTextRecord } from './typography-mutation-utils.js';

// Execute the installed factory arguments and native capture/apply/terminal,
// record preflight/install and compact-history helpers. Selection ingress,
// renderer/realtime transport and persistence are observed fixture ports, not
// browser or complete scene/Undo-Redo coverage.
const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const functions = new Map(), registrations = new Map();
let appearanceSession;
function visit(node) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'FunctionDeclaration' && node.id) functions.set(node.id.name, source.slice(node.start, node.end));
  if (node.type === 'VariableDeclarator' && node.id?.name && node.init) registrations.set(node.id.name, source.slice(node.init.start, node.init.end));
  if (node.type === 'AssignmentExpression' && node.left?.name === 'inspectorAppearanceTransactions') registrations.set(node.left.name, source.slice(node.right.start, node.right.end));
  if (node.type === 'CallExpression' && node.callee?.object?.name === 'inspectorSessions'
    && node.callee?.property?.name === 'register' && node.arguments[0]?.value === 'appearance') appearanceSession = source.slice(node.start, node.end);
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') visit(value);
  }
}
visit(parseAst(source));
const evaluate = (text, env) => Function('env', `with(env){return (${text});}`)(env);
const native = (name, env) => {
  assert.ok(functions.has(name), `installed native function ${name}`);
  return evaluate(functions.get(name), env);
};
const registered = (name, env) => {
  if (name === 'DESIGN_SHADER_FILL_PRESETS') {
    assert.match(source, /import \{ DESIGN_SHADER_FILL_PRESETS \} from '\.\/viewer-app\/shader-presets\.js'/);
    return DESIGN_SHADER_FILL_PRESETS;
  }
  assert.ok(registrations.has(name), `installed native registration ${name}`);
  return evaluate(registrations.get(name), env);
};
const copy = value => structuredClone(value);
const equivalent = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const noop = () => {};
const binding = (field, aliasId) => ({ field, value: { type: 'ALIAS', aliasId } });

function harness({ type = 'RECTANGLE', bound = false, local = false, mixed = false, mode = null, fixtureEntries = null } = {}) {
  const page = { id: fixtureEntries?.[0]?.pageId || 'page-a', type: 'PAGE', variableModeBySet: [{ setId: 'theme', modeId: 'light' }] };
  const documents = new Map([['shape', {
    id: 'shape', pageId: page.id, parentId: page.id, type, x: 10, y: 20, width: 100, height: 80,
    opacity: 0.8, cornerRadius: 4, visible: true, fills: [{ type: 'SOLID', color: '#123456', opacity: 0.6 }],
    custom: { retain: ['source'] },
    ...(bound ? { variableBindings: [binding('OPACITY', 'opacity')] } : {}),
    ...(mode ? { variableModeBySet: [{ setId: 'theme', modeId: mode }] } : {}),
  }]]);
  const state = { pageId: page.id, selectedId: local ? null : 'shape', activeLocalObjectId: local ? 'local' : null,
    selectedLayerTreeId: local ? 'local:local' : 'document:shape', selectedLayerTreeIds: [],
    activeTool: 'move', activeMoveTool: 'move', activeToolbarMode: 'design', localObjects: [],
    inspectorMutationPreview: null, inspectorMultiSelectionMutationPreview: null, variablesManagerOpen: false };
  const localHistory = { undo: [], redo: [], applying: false, suppressRecordDepth: 0 };
  const events = [], versions = new Map(), identities = new WeakMap();
  let identitySequence = 0, actor = 'actor-a', editable = true, onPublication = noop;
  const localRecords = createLocalObjectRecordUtils({ state, pageById: new Map([[page.id, page]]), currentPage: () => page,
    sanitizeLocalObjectParentId: id => id, worldRectForItem: item => item,
    currentPageBackgroundColor: () => '#FFFFFF', rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }) });
  state.localObjects = [localRecords.normalizeLocalObjectRecord({
    ...copy(documents.get('shape')), id: 'local', kind: 'rectangle', type: undefined, opacity: 0.65,
  })];
  if (fixtureEntries) {
    documents.clear();
    for (const entry of fixtureEntries.filter(entry => entry.owner === 'document')) documents.set(entry.sourceId, copy(entry.record));
    state.localObjects = fixtureEntries.filter(entry => entry.owner === 'local').map(entry => localRecords.normalizeLocalObjectRecord(copy(entry.record)));
    const first = fixtureEntries[0];
    state.selectedId = first.owner === 'document' ? first.sourceId : null;
    state.activeLocalObjectId = first.owner === 'local' ? first.sourceId : null;
    state.selectedLayerTreeId = `${first.owner}:${first.sourceId}`;
    state.selectedLayerTreeIds = fixtureEntries.map(entry => `${entry.owner}:${entry.sourceId}`);
  }
  function selection() {
    const keys = fixtureEntries ? fixtureEntries.map(entry => [entry.owner, entry.sourceId])
      : mixed ? [['document', 'shape'], ['local', 'local']] : [[local ? 'local' : 'document', local ? 'local' : 'shape']];
    const entries = keys.map(([owner, sourceId]) => {
      const record = owner === 'local' ? state.localObjects.find(item => item.id === sourceId) : documents.get(sourceId);
      return { owner, sourceId, key: `${owner}:${sourceId}`, pageId: page.id, record,
        inspectorNode: owner === 'local' ? localRecords.inspectorNodeForLocalObject(record) : record,
        locked: record.locked === true || fixtureEntries?.find(entry => entry.owner === owner && entry.sourceId === sourceId)?.locked === true,
        layerVirtual: fixtureEntries?.find(entry => entry.owner === owner && entry.sourceId === sourceId)?.layerVirtual === true };
    });
    return { entries, rootEntries: entries, primary: entries[0], isMulti: entries.length > 1 };
  }
  const collections = [{ id: 'theme', name: 'Theme', defaultModeId: 'light', modes: [{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }] }];
  const variables = [{ id: 'opacity', name: 'Opacity', collectionId: 'theme', resolvedType: 'FLOAT', valuesByMode: { light: 0.25, dark: 0.75 } },
    { id: 'visible', name: 'Visible', collectionId: 'theme', resolvedType: 'BOOLEAN', valuesByMode: { light: true, dark: false } }];
  const env = {
    state, nodeById: documents, pageById: new Map([[page.id, page]]), childrenById: new Map(), localHistory,
    variables, variableCollections: collections, variableById: new Map(variables.map(value => [value.id, value])),
    variableCollectionById: new Map(collections.map(value => [value.id, value])), variableDefinitionAvailableForBinding,
    inspectorAppearanceReady: true, inspectorAppearanceAttached: true, inspectorAppearanceEpoch: 0,
    inspectorAppearanceWriting: 0, inspectorAppearanceInteractionId: null, inspectorAppearanceTransactions: null,
    inspectorAppearanceUi: { readUi: () => ({ individualCornersOpen: false }), cancelInteractions: noop },
    inspectorPositionRecordVersions: versions, inspectorPositionRollbackDepth: 0, inspectorRecordBatchDepth: 0,
    pageSwitchSettleToken: 1, prototypePlayerSurface: false, versionHistory: { open: false }, documentContentRevision: 0,
    window: { FigmaViewerComments: { service: { getScopeEpoch: () => actor } } }, fileHeaderContextKey: () => 'doc',
    inspectorUiValue: () => ({ tab: 'design' }), viewerSessionAllowsMutation: () => editable,
    contextMenuIdentity(value) {
      if (!value || typeof value !== 'object') return '';
      if (!identities.has(value)) identities.set(value, ++identitySequence);
      return identities.get(value);
    },
    selectedInspectorSelectionModel: selection, buildMixedInspectorSelectionAggregate, mixedTextSelectionNodes,
    isTextDesignSelection: node => node.type === 'TEXT', currentPage: () => page,
    localObjectForId: id => state.localObjects.find(item => item.id === id),
    ...localRecords, cloneNodeRecord: copy, cloneLocalObject: copy, cloneHistoryValue: copy,
    resolveAutoLayoutChildContext, resizeAffineRecordDimensions,
    documentRecordsEquivalent: equivalent, decodedCornerRadiiValues, APPEARANCE_BLEND_MODE_GROUPS,
    figmaCornerRadiiValues: decodedCornerRadiiValues,
    nodeWithGeneratedRoundedRectPath: node => node,
    nativeStarPathData: () => assert.fail('not a shape-geometry fixture'), regularPolygonPathData: () => assert.fail('not a shape-geometry fixture'), nativeVectorPathRecord: noop,
    roundMetric: value => Math.round(value * 100) / 100,
    utils: { formatMetric: String, formatPercent: value => `${Math.round(value * 100)}%` },
    designSelectionHasVariantOwner: () => false, designVariableDisplayName: variable => variable.name,
    resolveActiveVariableModes, resolveInheritedVariableModes, nodeWithVariableAliasBindings, variableModeEntriesWithOverride, variableModeOverrideRequiresAutoLayoutReflow,
    activeVariableModesForNode: node => resolveActiveVariableModes(node, env), inheritedVariableModesForNode: node => resolveInheritedVariableModes(node, env),
    resolveVariableBoundNode, variableBindingScalar, paintColorVariableId, variableBindingAliasIdForField,
    prototypeVariableColor, variableResolver: createVariableResolver({ variables, variableCollections: collections }),
    prototypePlaybackVariableRecord: (id, modes) => env.variableById.get(id)?.valuesByMode[modes.get('theme') || 'light'],
    resolvedVariableBindingExpression: () => undefined,
    variableResolvedType: value => value.resolvedType,
    // Local read projection needs real owner-qualified ancestry. Scalar capture
    // still has no Layout conversion or reflow permission below.
    currentPageMixedHierarchy: () => createLiveSceneHierarchyView(createSceneHierarchyModel({
      pageId: page.id, documentById: documents, documentChildrenByParent: new Map(),
      localObjects: state.localObjects, rootDocumentIds: [...documents.keys()],
    }), (owner, id) => env.readInspectorPositionTarget(owner, id).record), autoLayoutInfo: () => null,
    autoLayoutReflowEntriesForDraft: () => assert.fail('Scalar Appearance must not invoke reflow'), localObjectFromInspectorDraft: () => assert.fail('Scalar Appearance must not convert Layout'),
    createInspectorAppearanceTransaction, createInspectorAppearanceCapture, createInspectorAppearanceNativeCommands,
    createInspectorAppearanceCommandExecutor, createInspectorAppearanceRecordPlan, createInspectorAppearanceLocalRecord,
    createInspectorAppearancePresentation, createInspectorAppearanceVisibilityCatalog, createInspectorRecordHistory,
    inspectorSessions: createInspectorSessionCoordinator(), planInspectorRecords, planImmediateLocalObjectBranchRecords,
    immediateLocalPresentation: { guardInteraction: options => !options.isCurrent || options.isCurrent() },
    withRealtimeNodeMirrorSuppressed: action => action(), withLocalHistorySuppressed(action) {
      localHistory.suppressRecordDepth++; try { return action(); } finally { localHistory.suppressRecordDepth--; }
    },
    syncNodeRecord(id, record) {
      documents.set(id, record);versions.set(`document:${id}`, (versions.get(`document:${id}`) || 0) + 1);
      events.push(['install', id, env.inspectorRecordBatchDepth]);return true;
    },
    replaceLocalObjectsState: records => { state.localObjects = records; },
    mirrorNodeMutationBatchToRealtime: entries => events.push(['mirror', entries.map(entry => entry.nodeId)]),
    publishContextMenu() { events.push(['context']);onPublication('context'); },
    clearDerivedNodeCaches: () => { env.documentContentRevision++; }, invalidateImmediateLocalObjectBranchCaches: noop,
    pendingSoftDeriveNodeIds: [], syncSceneMetadata: noop, pageBounds: () => ({ x: 0, y: 0, width: 400, height: 400 }), preserveViewportAfterBoundsOriginShift: noop,
    sceneNodeKey: (owner, id) => `${owner}:${id}`,
    immediatePresentationRecordTransition: (owner, targetId, previousRecord, record) => ({ owner, targetId, previousRecord, record }),
    publishImmediateDocumentPresentation(packet) { events.push(['publication', 'document', packet.phase, packet.kind]);onPublication('document');return true; },
    publishImmediateLocalObjectPresentation(_id, _previous, packet) { events.push(['publication', 'local', packet.phase, packet.kind]);onPublication('local');return true; },
    persistLocalScene: () => events.push(['persist']), scheduleInspectorMutationRefresh: options => events.push(['refresh', options.kind]),
    beginInspectorMutationPreview(kind, metadata) { state.inspectorMutationPreview = { kind, interactionId: metadata.interactionId };events.push(['prepare', kind]); },
    beginInspectorMultiSelectionMutationPreview(_selection, docs, locals, metadata) {
      events.push(['prepare-records', copy([...docs]), copy([...locals])]);
      state.inspectorMultiSelectionMutationPreview = { interactionId: metadata.interactionId };
    },
    cacheInteractiveInspectorSourceElements: id => events.push(['opacity-cache', id]),
    renderInteractiveInspectorPreviewLayer: () => events.push(['opacity-render']),
    updateInteractiveInspectorSourceOpacity: (id, value) => events.push(['opacity-source', id, value]),
    updateInteractiveInspectorPreviewOpacity: value => events.push(['opacity-preview', value]),
    endInspectorMutationPreview() { state.inspectorMutationPreview = null;events.push(['end']); },
    prepareInspectorMutationCommittedRaster: () => events.push(['raster-terminal']),
    scheduleInspectorMutationPreviewRelease: () => events.push(['release']),
    CONST: { LOCAL_HISTORY_LIMIT: 100 },
    createLocalHistorySnapshot: label => ({ label, nodes: copy([...documents.values()]), localObjects: copy(state.localObjects) }),
    pushLocalObjectsHistorySnapshot(label) { localHistory.undo.push({ label, localObjects: copy(state.localObjects) });localHistory.redo = []; },
    pushLocalHistorySnapshot(label) { localHistory.undo.push(env.createLocalHistorySnapshot(label));localHistory.redo = []; },
    openVariablesManager() { state.variablesManagerOpen = true;events.push(['manager']); },
    setActiveDesignMenu() { assert.fail('Appearance destination is the Variables Manager, not a Text-content popup'); },
    undoLocalHistory: () => false, redoLocalHistory: () => false,
    console: { warn: (_label, error) => { throw error; } },
  };
  installInactiveInspectorPrototypeHarness(env);
  for (const name of ['getInspectorAppearanceContext', 'inspectorAppearanceProjectTarget', 'inspectorAppearanceVariableModes',
    'resolveInspectorAppearanceNode', 'readInspectorAppearanceSelection',
    'readInspectorAppearancePresentation', 'inspectorAppearanceField', 'inspectorAppearanceRecordMutation',
    'inspectorAppearanceNativeCommandAllowed', 'captureInspectorAppearance', 'applyInspectorAppearanceValue', 'finishInspectorAppearance',
    'cancelInspectorAppearanceBeforeTransition', 'readInspectorPositionTarget', 'prepareInspectorSessionMutation',
    'autoLayoutPaintGeometry', 'changedBranchRecords', 'writeBranchRecords',
    'prepareInspectorRecordPlan', 'installInspectorRecordPlan', 'publishInspectorRecordPlan', 'syncInspectorSelectionRecordsFast',
    'documentNodeChangesHistorySnapshot', 'pushDocumentNodeChangesHistorySnapshot', 'refreshInspectorDocumentHistorySnapshot',
    'resolveNodeVariableBindings', 'resolvedVariableBindingScalar', 'resolveNodeVariablePaints',
    'resolveVariablePaintList', 'prototypePlaybackVariableColor', 'textVariableBindingId']) env[name] = native(name, env);
  for (const name of ['inspectorAppearanceLocalRecords', 'inspectorAppearancePresentation', 'inspectorAppearanceVisibilityCatalog',
    'inspectorAppearanceCommands', 'inspectorAppearanceCapture', 'inspectorAppearanceRecordPlan', 'inspectorAppearanceHistory',
    'inspectorAppearanceTransactions', 'executeInspectorAppearanceCommand']) env[name] = registered(name, env);
  assert.ok(appearanceSession);evaluate(appearanceSession, env);
  const operation = () => {
    const scope = env.getInspectorAppearanceContext();
    return { ...scope, isCurrent: () => {
      const live = env.getInspectorAppearanceContext();
      return live.available && live.scopeKey === scope.scopeKey && live.pageId === scope.pageId
        && live.pageRevision === scope.pageRevision && live.selectionKey === scope.selectionKey;
    } };
  };
  return { env, state, documents, localHistory, events, operation, owner: env.inspectorAppearanceTransactions,
    execute: command => env.executeInspectorAppearanceCommand(command, operation()),
    actor: value => { actor = value; }, editable: value => { editable = value; }, onPublication: value => { onPublication = value; } };
}


export { harness as createInstalledAppearanceHarness, native as installedNative, registered as installedRegistration, copy, binding };

/** Connect the actual typed store to the installed native transaction/commands.
 * Parsing/formatting are fixture ports; record and history ownership is native. */
export function connectInstalledAppearanceStore(harness, createStore) {
  const { env, owner } = harness;
  const store = createStore({ report: error => { throw error; } });
  env.inspectorAppearanceUi = { readUi: () => store.getState().readUi(), cancelInteractions: () => store.getState().cancelInteractions() };
  store.getState().connect({
    context: env.getInspectorAppearanceContext,
    read: ui => env.inspectorAppearancePresentation.read(env.readInspectorAppearanceSelection(), ui),
    menu: descriptor => env.inspectorAppearancePresentation.menu(env.readInspectorAppearanceSelection(), descriptor),
    visibilityVariables: (query, sourceId) => env.inspectorAppearanceVisibilityCatalog.read(env.readInspectorAppearanceSelection(), query, sourceId),
    parse: value => { const text = String(value).trim().replace(/%$/, '');return text && Number.isFinite(Number(text)) ? Number(text) : null; },
    format: (_target, value) => String(value),
    begin: owner.begin, preview: owner.preview, finish: owner.finish, completion: owner.result,
    beginBlend: owner.beginBlend, chooseBlend: owner.chooseBlend, cancelBlend: owner.cancelBlend,
    execute: env.executeInspectorAppearanceCommand, uiChanged: noop,
  });
  return store;
}

/** Execute the retained native publication wrappers and actual five-surface
 * transport. Renderer/realtime delivery is observed, not browser/server proof. */
export function observeInstalledAppearancePresentation(harness) {
  const deliveries = [], publications = [];
  const presentation = createImmediateLocalPresentation({ derive: record => ({
    inspectorNode: record,
    worldRect: { x: record.x, y: record.y, width: record.width, height: record.height },
  }) });
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) presentation.subscribe(surface, snapshot => {
    deliveries.push({ surface, snapshot });
    return true;
  });
  Object.assign(harness.env, {
    immediateLocalPresentation: presentation,
    performanceAuditBeaconEnabled: false,
    immediatePresentationMutationAudit: null,
    reconcileRealtimePreviewPublication: publication => { publications.push(publication); },
  });
  for (const name of ['publishImmediateDocumentPresentation', 'publishImmediateLocalObjectPresentation']) {
    harness.env[name] = native(name, harness.env);
  }
  return { presentation, deliveries, publications };
}
