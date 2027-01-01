import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRecordPaintEditorEngine } from './paint-editor-record-gesture.js';
import { installCanvasPrototypeFlowsHarness } from './inspector-session-test-support.mjs';
import { createInstalledAppearanceHarness, installedNative, observeInstalledAppearancePresentation } from './inspector-appearance-native-test-support.mjs';
import { createInspectorPaintTargets } from './inspector-paint-targets.js';
import { createPaintEditorValues } from './paint-editor-values.js';
import { createPaintEditorPresentation } from './paint-editor-presentation.js';
import * as utils from '../core/utils.js';
import * as contrast from './color-contrast-utils.js';
import { applyTypographyDraftToLocalTextRecord, fontWeightForStyle } from './typography-mutation-utils.js';

const bundle = await build({ entryPoints: [new URL('../src/features/paint-editor/store.ts', import.meta.url).pathname],
  bundle: true, write: false, platform: 'node', format: 'esm' });
const { createPaintEditorStore } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);
const copy = value => structuredClone(value);
const noop = () => {};

// Real typed store, capture, targets, paint values/projector, complete node/local
// plan, scoped native installation/publication, history factories and native
// Undo/Redo dispatch/restoration. Browser chrome/camera, transport and storage
// remain explicit observations. The new captured preview/terminal ports below
// are a concrete integration recipe, not an already-mounted entrance.
export function createRecordPaintTestHarness({ mixed = false, local = false, collection = 'fills', collections, rawLocal = false, engineFactory = createRecordPaintEditorEngine } = {}) {
  const h = createInstalledAppearanceHarness({ mixed, local }), { env, state, documents, localHistory } = h;
  // The installed history finally path publishes Canvas Flows. This other
  // domain keeps that root explicitly cold while executing its actual publisher.
  installCanvasPrototypeFlowsHarness(env);
  const calls = { begin: [], terminal: [], release: [], persist: [], reports: [], ui: 0 };
  const faults = {};
  const originalIdentity = env.contextMenuIdentity;
  env.contextMenuIdentity = value => value && typeof value === 'object' ? originalIdentity(value) : 0;
  Object.assign(env, { utils, ...contrast, fontWeightForStyle, applyTypographyDraftToLocalTextRecord,
    variableById: new Map(), variableResolver: { resolveColor: () => null }, variableCollectionRows: () => [],
    variableLibraries: [], providerFillStyles: [], localStyleNodes: () => [], activeVariableModesForNode: () => new Map(),
    isPrimitiveShapeDesignSelection: node => node.type === 'RECTANGLE', readPaintCollection: (node, key) => node[key] || [],
    styleRefMatchesNode: () => false, contrastSelectionNode: node => node, contrastBackgroundColorForNode: () => '#FFFFFF',
    wcagContrastRatio: contrast.contrastRatio, sceneDocumentImageHref: () => '', sceneDocumentVideoHref: () => '',
    currentPageColorSwatches: () => [], shaderPresets: [], variablesPreviewDefinitionsUnchanged: () => true });
  for (const name of ['rgbaParts', 'figmaColorChannelByte', 'rgbaToHex', 'colorHexToken', 'rgbaFromParts', 'rgbaFromPreciseParts',
    'rgbToHsv', 'hsvToRgb', 'paintDisplayColor', 'paintPreviewBackground', 'assetPreviewUrlForPaint', 'videoPreviewUrlForPaint',
    'designColorPickerVariantForEditor', 'gradientStopsForPaint', 'defaultGradientCompanionColor', 'defaultPaintForType',
    'roundMetric', 'imageAdjustmentValues', 'imageAdjustmentFilter', 'imageAdjustmentFilterStyle', 'imageTransformRotationDegrees',
    'normalizeLayoutGuide', 'selectedLayoutGuides', 'colorContrastRatio', 'paintCssColorWithOpacity',
    'paintWithGradientStops', 'gradientStopInsertIndex', 'gradientStopColorAtPosition', 'gradientHandlePositionPoints',
    'normalizedGradientHandleTriplet', 'gradientPaintTransformForType', 'gradientPaintTransformFromHandles',
    'gradientPaintTransformFromThreeHandles', 'invertPaintMatrix', 'transformPaintPoint', 'linearGradientHandleAttrs',
    'radialGradientHandleAttrs', 'mediaAdjustmentPatch', 'clonePaint', 'effectTypeValue', 'effectDefaultColorForType',
    'effectSupportsColor', 'normalizeEffectRecord', 'selectionColorStyleReplacementPaint', 'localObjectFromInspectorDraft',
    'preparePaintRecordPlan', 'nextPaintNodeRecordVersion', 'captureLocalHistoryCursor', 'inspectorSelectionPreviewRecords',
    'beginInspectorMultiSelectionMutationPreview', 'createLocalHistorySnapshot', 'createLocalObjectsHistorySnapshot',
    'pushLocalHistorySnapshot', 'pushLocalObjectsHistorySnapshot', 'inverseDocumentNodeChangesHistorySnapshot',
    'syncNodeBranchRecordsFast', 'immediateDocumentTransitionsForEntries',
    'restoreLocalObjectsHistorySnapshot', 'restoreDocumentNodeChangesHistorySnapshot', 'restoreLocalHistorySnapshot',
    'undoLocalHistory', 'redoLocalHistory']) env[name] = installedNative(name, env);
  if (collection === 'strokes') {
    for (const node of [documents.get('shape'), state.localObjects[0]]) node.strokes = copy(node.fills);
  }
  if (collection === 'effects') {
    for (const node of [documents.get('shape'), state.localObjects[0]]) node.effects = [{ type: 'DROP_SHADOW', visible: true, blendMode: 'NORMAL',
      radius: 6.25, spread: -1.5, offset: { x: 2.125, y: 7.25 }, color: 'rgba(16, 32, 64, 0.4)', showShadowBehindNode: false,
      privateEffect: { retained: true } }];
  }
  if (rawLocal) { delete state.localObjects[0].opacity;delete state.localObjects[0].cornerRadius; }
  const page = env.currentPage();
  Object.assign(env, {
    nodes: [...documents.values()], data: { pages: [page] }, CONST: { LOCAL_HISTORY_LIMIT: 100 },
    variableDefinitionStateForStorage: () => null, persistedDocumentChangedNodeIds: new Set(),
    pageViewportCameraSnapshot: () => null, pageViewportCameraByPageId: new Map(),
    layerTreeCacheByPageId: new Map(), localScenePaintPreviewIds: new Set(), localScenePaintPreviewReleaseAfter: 0,
    clearPaintMutationRefresh: noop, closeFillHexAutocomplete: noop, endPaintMutationPreview: noop,
    endInspectorMutationPreview: () => { state.inspectorMutationPreview = null; },
    captureInspectorSelectionState: () => ({ selectedId: state.selectedId }), persistenceSignature: JSON.stringify,
    rememberCurrentPageCameraForSwitch: noop, prototypePageWithNormalizedDeviceSettings: value => value,
    layersUi: { pruneLayerDisclosurePages: noop }, commentsUi: { retire: noop }, cancelCommentComposer: noop,
    restorePersistedDocumentChangeTracker: noop, isUserVisiblePage: () => true, userVisiblePages: () => env.data.pages,
    applyPageViewportCameraSnapshot: () => false, restorePageViewportCamera: () => false,
    buildLayerTreeForPage: () => ({ byId: new Map(env.selectedInspectorSelectionModel().entries.map(entry => [entry.key, {
      layerSelectionKind: entry.owner, ...(entry.owner === 'local' ? { layerLocalObjectId: entry.sourceId } : {}) }])) }),
    editableDocumentVectorGeometry: () => null, reconcilePrototypeInteractionStateAfterHistoryRestore: noop,
    syncViewerLocationFromCurrentSelection: noop, buildComponentBrowserEntries: noop, sceneGraphView: null,
    mirrorAllPagesToRealtime: () => assert.fail('A paint edit must not change page metadata'),
    syncSelectionSurfaces: () => calls.ui++, initializeInspectorModules: () => null,
    renderSidebar: noop, renderSidebarPanel: noop, renderInspector: noop, renderQuickToolbar: noop, renderCanvas: noop,
    applyNodeStyleRefs: value => value, sceneBoundsMatch: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    incrementalDeriveNodeIsSafe: () => false,
    window: { ...env.window, FigmigEditorUI: { cancelInspectorFrameInteractions: noop } },
    cancelInspectorSessionsBeforeTransition: () => env.inspectorSessions.beforeTransition(),
    rebuildNodeCollections() { documents.clear();for (const node of env.nodes) documents.set(node.id, node); },
  });
  const originalSync = env.syncNodeRecord;
  env.syncNodeRecord = (id, record) => {
    const result = originalSync(id, record), index = env.nodes.findIndex(value => value.id === id);
    if (index >= 0) env.nodes[index] = record;
    return result;
  };
  const observed = observeInstalledAppearancePresentation(h);
  const scope = { scopeKey: 'paint-fixture', documentId: 'doc', actorKey: 'actor-a', pageId: page.id,
    selectionKey: mixed ? 'mixed' : local ? 'local' : 'document', routeKey: 'design', generation: 0,
    permissionEpoch: 0, editorEpoch: 0, available: true, editable: true };
  const readers = createInspectorPaintTargets({ getState: () => state,
    selectedInspectorSelectionModel: env.selectedInspectorSelectionModel,
    readTarget: env.readInspectorPositionTarget, readPage: id => env.pageById.get(id), normalizedDrawToolName: () => 'pen',
    selectionColorEntry: () => null, selectionColorScopeForEntry: () => null, selectionColorScopeIsCurrent: () => false,
    readStyle: () => null, readVariable: () => null, readAuxiliaryVersion: () => null,
    dependencies: () => ({ sources: [] }), allowMissingSlot: () => false, pencilToolId: 'design-pencil' });
  let pinnedPrimary = null;
  const store = createPaintEditorStore({ report: error => calls.reports.push(error) });
  const ui = () => store.getState(), projector = createPaintEditorPresentation(env);
  const native = { ...env, ...readers, clamp: utils.clamp, projectLocal: env.inspectorNodeForLocalObject,
    ...(collections ? { collections } : {}),
    prepare: env.preparePaintRecordPlan, install: (...args) => env.installInspectorRecordPlan(...args),
    nextVersion: env.nextPaintNodeRecordVersion, clone: (_owner, record) => copy(record),
    history: { history: localHistory, pushDocument: env.pushDocumentNodeChangesHistorySnapshot,
      pushLocal: env.pushLocalObjectsHistorySnapshot,
      pushFull: (label, metadata) => env.pushLocalHistorySnapshot(label, { ...metadata, historyDomain: 'inspector-paint' }),
      createFull: label => env.createLocalHistorySnapshot(label, { historyDomain: 'inspector-paint' }),
      refreshDocument: env.refreshInspectorDocumentHistorySnapshot, clone: copy },
    primary: () => pinnedPrimary,
    initialValue(snapshot, _target, control) {
      faults.initialValue?.();
      return control?.field === 'opacity' ? String(snapshot.slots[0].item.opacity * 100)
        : control ? env.colorHexToken(snapshot.slots[0].item.color) : '';
    },
    beforeBegin(snapshot, metadata) { faults.beforeBegin?.();return metadata.isCurrent(); },
    beginPreview(snapshot, metadata) {
      const selectedSources = snapshot.sources.filter(source => snapshot.slots.some(slot => slot.owner === source.owner && slot.id === source.id));
      const preview = env.beginInspectorMultiSelectionMutationPreview({ primary: { owner: metadata.primaryOwner, sourceId: metadata.primaryTargetId } },
        new Map(selectedSources.filter(source => source.owner === 'document').map(source => [source.id, source.record])),
        new Map(selectedSources.filter(source => source.owner === 'local').map(source => [source.id, source.record])), metadata);
      calls.begin.push(preview);faults.beginPreview?.();return !!preview && metadata.isCurrent();
    },
    releasePreview(metadata) {
      calls.release.push(metadata);
      if (state.inspectorMultiSelectionMutationPreview?.interactionId === metadata.interactionId) state.inspectorMultiSelectionMutationPreview = null;
    },
    publishRecords(plan, metadata) { faults.publishRecords?.();return env.publishInspectorRecordPlan(plan, metadata); },
    present(plan, metadata) {
      faults.present?.();
      const primary = plan.changes.find(change => change.owner === metadata.primaryOwner && change.id === metadata.primaryTargetId) || plan.changes[0];
      const changes = plan.changes.map(change => ({ owner: change.owner, targetId: change.id, previousRecord: change.previousRecord, record: change.record }));
      const edit = { ...metadata, previousRecord: primary.previousRecord, relatedChanges: changes };
      if (primary.owner === 'document') env.publishImmediateDocumentPresentation({ targetId: primary.id, record: primary.record, ...edit });
      else env.publishImmediateLocalObjectPresentation(primary.id, primary.previousRecord, edit);
      return metadata.isCurrent();
    },
    finishPreview(metadata) {
      faults.finishPreview?.();calls.terminal.push(metadata);
      if (state.inspectorMultiSelectionMutationPreview?.interactionId !== metadata.interactionId) return false;
      state.inspectorMultiSelectionMutationPreview = null;return metadata.isCurrent();
    },
    persist(metadata) { faults.persist?.();calls.persist.push(metadata);env.persistLocalScene();return metadata.isCurrent(); },
    publishUi() { faults.publishUi?.();ui().publish(); },
  };
  const engine = engineFactory({ native, environment: h, scope, readUi: ui, engine: {
    values: createPaintEditorValues(env), readUi: () => ui().ui,
    capture: { ...readers, getContext: () => scope,
      resolveTarget(request, context) {
        const result = readers.resolveTarget(request, context), primary = env.selectedInspectorSelectionModel().primary;
        pinnedPrimary = { owner: primary.owner, id: primary.sourceId };return result;
      },
      cloneRecord: (_owner, record) => copy(record), canUse: () => scope.editable,
      report: error => calls.reports.push(error) },
    project(snapshot, target, presentationUi) {
      const source = snapshot.sources.find(entry => entry.owner === pinnedPrimary.owner && entry.id === pinnedPrimary.id);
      const node = source.owner === 'local' ? env.inspectorNodeForLocalObject(source.record) : source.record;
      return projector.read({ active: true, node, editor: target, editable: snapshot.context.editable }, presentationUi);
    },
    report: error => calls.reports.push(error),
  } });
  ui().connect(engine);
  return { ...h, native, calls, faults, observed, scope, engine, ui,
    open: () => ui().open({ collection, index: 0 }),
    records: () => ({ documents: copy([...documents.values()]), locals: copy(state.localObjects) }),
    count: () => localHistory.undo.length,
  };
}
