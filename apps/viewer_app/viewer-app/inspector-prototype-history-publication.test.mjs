/** Complete installed native history restorers/dispatch and Inspector/Canvas
 * Prototype contexts, publication and selection preflight. Local normalization and the selection
 * controller are real. Record installation, renderer/camera, storage/realtime
 * and the mounted publisher are explicit observed fixture ports. This does not
 * claim mounted UI, complete scene rendering or Interaction-editor coverage.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { viewerFunctionSource, viewerFactoryPortSource } from './viewer-function-test-support.mjs';
import { createInstalledAppearanceHarness } from './inspector-appearance-native-test-support.mjs';
import { createInspectorPrototypeNativeSource } from './inspector-prototype-native-source.js';
import { createInspectorPrototypeReactAdapter } from './inspector-prototype-react-adapter.js';
import { createPrototypeInteractionAuthority } from './prototype-interaction-authority.js';
import { createSelectionController } from '../state/selection-controller.js';
import { closePrototypeInteractionEditorStateFromControl, provisionalPrototypeInteractionShouldRollback } from './prototype-interaction-editor-state.js';
import { DEV_MODE_READY_HISTORY_KEYS } from './dev-mode-ready-history.js';
import { prototypeDeviceSettings, prototypePageWithDeviceValue,
  prototypePageWithCustomDeviceSetting, prototypePageWithNormalizedDeviceSettings } from './prototype-device-settings.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const declarations = ['cloneHistoryValue', 'createLocalHistorySnapshot', 'createLocalObjectsHistorySnapshot',
  'createPageBackgroundHistorySnapshot', 'restoreDevModeReadyHistorySnapshot',
  'restoreEffectStyleSelectionHistorySnapshot', 'restoreLocalObjectsHistorySnapshot',
  'restoreDocumentNodeChangesHistorySnapshot', 'restorePageBackgroundHistorySnapshot',
  'restoreLocalHistorySnapshot', 'undoLocalHistory', 'redoLocalHistory', 'getInspectorPrototypeContext',
  'publishInspectorPrototype', 'getCanvasPrototypeFlowContext', 'publishCanvasPrototypeFlows',
  'prepareInspectorPrototypeSelectionCommit'];
const clone = value => structuredClone(value);
const noop = () => {};

function customPage(page, width, height, orientation = 'LANDSCAPE') {
  let next = prototypePageWithDeviceValue(page, 'Custom size');
  for (const [field, value] of [['width', width], ['height', height], ['orientation', orientation]]) {
    next = prototypePageWithCustomDeviceSetting(next, field, value);
  }
  return next;
}

function harness() {
  const h = createInstalledAppearanceHarness(), { env, state, documents, localHistory } = h;
  const page = customPage({ ...env.currentPage(), name: 'Original Page', backgroundColor: '#EEEEEE',
    backgroundVisible: true, topLevelIds: ['shape'], privatePage: { retain: 'page-owned' } }, 640, 480);
  const otherPage = { id: 'page-b', type: 'PAGE', name: 'Foreign Page', privatePage: { retain: 'other' } };
  const otherNode = { id: 'foreign', pageId: otherPage.id, parentId: otherPage.id, type: 'FRAME', name: 'Foreign',
    privateNode: { retain: 'other' } };
  documents.set(otherNode.id, otherNode);
  env.pageById.set(page.id, page);env.pageById.set(otherPage.id, otherPage);
  state.selectedLayerTreeIds = ['document:shape'];state.layerSelectionAnchorId = 'document:shape';
  state.viewport = { zoom: 1, scale: 1, panX: 0, panY: 0 };
  const events = [], publications = [], canvasPublications = [], faults = {}, documentClasses = new Set();
  const carrier = { hidden: false }, camera = { style: {} };
  let visible = null, canvasVisible = null;
  function observe(kind, detail = null) {
    const context = env.getInspectorPrototypeContext();
    events.push({ kind, detail, applying: localHistory.applying, available: context.available,
      pageId: state.pageId, settings: clone(prototypeDeviceSettings(env.currentPage())),
      page: clone(env.currentPage()), node: clone(documents.get('shape')), local: clone(state.localObjects[0]) });
    if (faults.throwAt === kind) throw faults.error;
  }
  function renderPort(kind) {
    observe(kind);
    // A native render can visit the mounted island while history still owns
    // installation. Use the real publisher/context; only its UI sink is a port.
    env.publishInspectorPrototype();
    if (kind === 'canvas' || kind === 'full-render') env.publishCanvasPrototypeFlows();
  }
  Object.assign(env, {
    nodes: [...documents.values()], data: { pages: [page, otherPage] },
    currentPage: () => env.pageById.get(state.pageId) || null,
    inspectorPrototypeReady: true, inspectorPrototypeAttached: true, inspectorPrototypeEpoch: 0,
    canvasPrototypeFlowsReady: true, canvasPrototypeFlowAccessEpoch: 0,
    prototypePlayerSurface: false, prototypeFlowStartingPointDrag: null,
    pageSwitchSettleToken: 0, versionHistory: { open: false },
    nativeInspectorPrototype: null, variableDefinitionRevision: 0,
    viewerContext: { documentId: 'document-a', me: { id: 'actor-a' } },
    initialNodeById: new Map([...documents].map(([id, node]) => [id, clone(node)])),
    inspectorUiValue: () => ({ tab: 'prototype' }), DEV_MODE_READY_HISTORY_KEYS,
    document: { body: { classList: { contains: name => documentClasses.has(name) } },
      getElementById: id => id === 'editor-prototype-flow-carrier' ? carrier
        : id === 'editor-prototype-flow-camera' ? camera : null }, applyingRealtimeUpdate: false,
    // These DOM/geometry ports observe the actual permanent-carrier publisher;
    // they do not simulate a React root, native drag, or renderer pixels.
    sceneDomBounds: () => ({ x: 0, y: 0, width: 800, height: 600 }),
    canvasChromeInsets: () => ({ left: 4, top: 8 }), roundMetric: value => value,
    variableDefinitionStateForStorage: () => null, persistedDocumentChangedNodeIds: new Set(),
    pageViewportCameraSnapshot: () => null, pageViewportCameraByPageId: new Map(),
    layerTreeCacheByPageId: new Map(), localScenePaintPreviewIds: new Set(), localScenePaintPreviewReleaseAfter: 0,
    clearPaintMutationRefresh: noop, closeFillHexAutocomplete: noop, endPaintMutationPreview: noop,
    endInspectorMutationPreview: () => { state.inspectorMutationPreview = null; },
    captureInspectorSelectionState: () => ({ selectedId: state.selectedId }), persistenceSignature: JSON.stringify,
    rememberCurrentPageCameraForSwitch: noop, prototypePageWithNormalizedDeviceSettings,
    layersUi: { pruneLayerDisclosurePages: noop }, commentsUi: { retire: noop }, cancelCommentComposer: noop,
    restorePersistedDocumentChangeTracker: noop, isUserVisiblePage: () => true, userVisiblePages: () => env.data.pages,
    applyPageViewportCameraSnapshot: () => false, restorePageViewportCamera: () => false,
    buildLayerTreeForPage: () => ({ byId: new Map([
      ...env.nodes.map(node => [`document:${node.id}`, { layerSelectionKind: 'document' }]),
      ...state.localObjects.map(local => [`local:${local.id}`, { layerSelectionKind: 'local', layerLocalObjectId: local.id }]),
    ]) }),
    editableDocumentVectorGeometry: () => null, reconcilePrototypeInteractionStateAfterHistoryRestore: noop,
    syncViewerLocationFromCurrentSelection: () => observe('location'), buildComponentBrowserEntries: noop,
    sceneGraphView: null, mirrorAllPagesToRealtime: () => observe('mirror-pages'),
    mirrorNodeMutationBatchToRealtime: entries => observe('mirror-nodes', entries.map(entry => entry.nodeId)),
    syncSelectionSurfaces: () => renderPort('selection-surfaces'),
    initializeInspectorModules: () => ({ core: { invalidateInspector: () => observe('invalidate-inspector') } }),
    renderSidebar: () => renderPort('sidebar'), renderSidebarPanel: () => renderPort('sidebar-panel'),
    renderInspector: () => renderPort('inspector'), renderQuickToolbar: () => renderPort('toolbar'),
    renderCanvas: () => renderPort('canvas'), render: () => renderPort('full-render'),
    refreshDevModeReadyChromeForNodes: ids => { observe('dev-chrome', ids);env.publishInspectorPrototype(); },
    applyNodeStyleRefs: value => value, sceneBoundsMatch: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    persistLocalScene: () => observe('persist'),
    cancelInspectorSessionsBeforeTransition: () => !faults.transitionVeto,
    pageBackgroundMutationHistorySnapshot: null, syncCanvasColorVariable: () => observe('canvas-color'),
    mirrorPageMutationToRealtime: id => observe('mirror-page', id),
    switchToPage(id, options) { state.pageId = id;observe('switch-page', options); },
    rebuildNodeCollections() { documents.clear();for (const node of env.nodes) documents.set(node.id, node); },
    closePrototypeInteractionEditorFromControl: () => { state.prototypeInteractionEditor = null;return true; },
    window: { ...env.window, FigmaViewerSessionAccess: { role: 'edit', mode: 'design' }, FigmigEditorUI: { cancelInspectorFrameInteractions: noop,
      publishInspectorPrototype() {
        const context = env.getInspectorPrototypeContext();
        const publication = { applying: localHistory.applying, available: context.available, editable: context.editable,
          pageId: state.pageId, settings: clone(prototypeDeviceSettings(env.currentPage())),
          page: clone(env.currentPage()), node: clone(documents.get('shape')), local: clone(state.localObjects[0]) };
        publications.push(publication);events.push({ kind: 'publish', ...publication });
        visible = context.available ? publication : null;
        if (faults.publisherThrow) throw faults.error;
      },
      publishCanvasPrototypeFlows() {
        const context = env.getCanvasPrototypeFlowContext();
        const publication = { applying: localHistory.applying, available: context.available, editable: context.editable,
          hidden: carrier.hidden, pageId: state.pageId, page: clone(env.currentPage()),
          node: clone(documents.get('shape')), local: clone(state.localObjects[0]), camera: clone(camera.style) };
        canvasPublications.push(publication);events.push({ kind: 'publish-canvas', ...publication });
        canvasVisible = context.available ? publication : null;
        if (faults.canvasPublisherThrow) throw faults.error;
      } } },
  });
  // Whole installed restorers retain their actual branches. These two ports
  // install native-selected records; their internals are covered separately by
  // native-install tests and are deliberately not copied into this fixture.
  const originalSync = env.syncNodeRecord;
  env.syncNodeRecord = (id, record) => {
    observe('install-document', id);const result = originalSync(id, record);
    const index = env.nodes.findIndex(node => node.id === id);if (index >= 0) env.nodes[index] = record;
    return result;
  };
  env.syncNodeBranchRecordsFast = entries => {
    observe('install-branch', entries.map(entry => entry.nodeId));
    if (faults.branchReject) return false;
    for (const entry of entries) env.syncNodeRecord(entry.nodeId, entry.node);
    return true;
  };
  env.syncInspectorSelectionRecordsFast = (documentRecords, localRecords, options) => {
    observe('install-selection', { source: options.source, phase: options.phase });
    if (faults.selectionReject) return false;
    for (const [id, record] of documentRecords) env.syncNodeRecord(id, record);
    state.localObjects = state.localObjects.map(record => localRecords.get(record.id) || record);
    if (options.persist !== false) env.persistLocalScene();
    env.renderInspector();return true;
  };
  for (const name of declarations) {
    env[name] = Function('env', `with (env) { ${viewerFunctionSource(source, name)};return ${name}; }`)(env);
  }
  function resetEvents() { events.length = 0;publications.length = 0;canvasPublications.length = 0;visible = null;canvasVisible = null; }
  return { ...h, env, events, publications, canvasPublications, carrier, camera, faults, documentClasses,
    resetEvents, visible: () => visible, canvasVisible: () => canvasVisible };
}

test('actual Prototype permission context captures role, mode, readonly, mutation permission and realtime ingress scalars', () => {
  const h = harness(), { env } = h;
  assert.deepEqual(JSON.parse(env.getInspectorPrototypeContext().permissionKey), ['edit', 'design', false, true, false]);
  assert.deepEqual(JSON.parse(env.getCanvasPrototypeFlowContext().permissionKey), ['edit', 'design', false, true, false]);
  env.window.FigmaViewerSessionAccess.role = 'viewer';env.window.FigmaViewerSessionAccess.mode = 'readonly';
  h.documentClasses.add('viewer-mode-readonly');h.editable(false);env.applyingRealtimeUpdate = true;
  const context = env.getInspectorPrototypeContext();
  assert.deepEqual(JSON.parse(context.permissionKey), ['viewer', 'readonly', true, false, true]);
  assert.equal(context.editable, false);
  assert.deepEqual(JSON.parse(env.getCanvasPrototypeFlowContext().permissionKey), ['viewer', 'readonly', true, false, true]);
  assert.equal(env.getCanvasPrototypeFlowContext().editable, false);
});

function selectionFields(h) {
  return { pageId: h.state.pageId, selectedId: 'shape', selectedLayerTreeId: 'document:shape',
    selectedLayerTreeIds: ['document:shape'], layerSelectionAnchorId: 'document:shape', activeLocalObjectId: null };
}

const restoreCases = [
  { name: 'dev-ready compact', prepare(h) {
    h.documents.get('shape').devModeReady = true;
    return { ...selectionFields(h), kind: 'dev-mode-ready', changes: [{ nodeId: 'shape', before: { devModeReady: false } }] };
  }, assertOwned(h) { assert.equal(h.documents.get('shape').devModeReady, false); } },
  { name: 'effect-style compact', prepare(h) {
    const before = { ...clone(h.documents.get('shape')), effects: [{ type: 'DROP_SHADOW', radius: 12, privateEffect: 'retained' }] };
    return { ...selectionFields(h), kind: 'effect-style-selection', primaryOwner: 'document', primaryTargetId: 'shape',
      changes: [{ owner: 'document', targetId: 'shape', before }], presentation: { interactionId: 'history-effect-a' } };
  }, assertOwned(h) { assert.deepEqual(h.documents.get('shape').effects, [{ type: 'DROP_SHADOW', radius: 12, privateEffect: 'retained' }]); } },
  { name: 'local compact', prepare(h) {
    const snapshot = h.env.createLocalObjectsHistorySnapshot('local before');
    snapshot.localObjects[0].name = 'Restored local';return snapshot;
  }, assertOwned(h) { assert.equal(h.state.localObjects[0].name, 'Restored local'); } },
  { name: 'document compact', prepare(h) {
    return { ...selectionFields(h), kind: 'document-node-changes', changes: [{ nodeId: 'shape',
      before: { ...clone(h.documents.get('shape')), name: 'Restored document', prototypeDescription: 'Restored prototype' } }] };
  }, assertOwned(h) { assert.equal(h.documents.get('shape').name, 'Restored document');assert.equal(h.documents.get('shape').prototypeDescription, 'Restored prototype'); } },
  { name: 'Page background compact', prepare(h) {
    const snapshot = h.env.createPageBackgroundHistorySnapshot('Page before');
    snapshot.background = { backgroundColor: '#223344', backgroundVisible: false };return snapshot;
  }, assertOwned(h) { assert.equal(h.env.currentPage().backgroundColor, '#223344');assert.equal(h.env.currentPage().backgroundVisible, false); } },
  { name: 'full Custom document', prepare(h) {
    const snapshot = h.env.createLocalHistorySnapshot('Custom before', { historyDomain: 'inspector-prototype' });
    snapshot.pages[0] = customPage(snapshot.pages[0], 1024, 768, 'PORTRAIT');
    snapshot.nodes.find(node => node.id === 'shape').name = 'Restored full';return snapshot;
  }, assertOwned(h) { assert.equal(h.documents.get('shape').name, 'Restored full');assert.equal(prototypeDeviceSettings(h.env.currentPage()).width, 1024); } },
];

function assertSettled(h, { rendered = true } = {}) {
  assert.equal(h.localHistory.applying, false);
  const terminal = h.publications.at(-1);
  assert.ok(terminal, 'Restore must publish after its native applying owner settles');
  assert.equal(terminal.applying, false);assert.equal(terminal.available, true);
  assert.strictEqual(h.visible(), terminal);
  assert.deepEqual(h.events.slice(-2).map(event => event.kind), ['publish', 'publish-canvas']);
  assert.deepEqual(terminal.page, h.env.currentPage());assert.deepEqual(terminal.node, h.documents.get('shape'));
  assert.deepEqual(terminal.local, h.state.localObjects[0]);
  assert.equal(h.publications.filter(publication => !publication.applying).length, 1);
  const canvasTerminal = h.canvasPublications.at(-1);
  assert.ok(canvasTerminal, 'Restore must republish Canvas after native applying settles');
  assert.equal(canvasTerminal.applying, false);assert.equal(canvasTerminal.available, true);
  assert.equal(canvasTerminal.hidden, false);assert.equal(h.carrier.hidden, false);
  assert.strictEqual(h.canvasVisible(), canvasTerminal);
  assert.deepEqual(canvasTerminal.page, h.env.currentPage());assert.deepEqual(canvasTerminal.node, h.documents.get('shape'));
  assert.deepEqual(canvasTerminal.local, h.state.localObjects[0]);
  assert.equal(h.canvasPublications.filter(publication => !publication.applying).length, 1);
  assert.equal(canvasTerminal.camera.width, '800px');assert.equal(canvasTerminal.camera.height, '600px');
  assert.equal(canvasTerminal.camera.transform, `translate(${h.state.viewport.panX + 4}px, ${h.state.viewport.panY + 8}px) scale(${h.state.viewport.scale})`);
  if (rendered) {
    assert.ok(h.publications.some(publication => publication.applying && !publication.available),
      'Native rendering visits the unavailable context before terminal publication');
  }
  for (const publication of h.publications.filter(value => value.applying)) assert.equal(publication.available, false);
  for (const publication of h.canvasPublications.filter(value => value.applying)) {
    assert.equal(publication.available, false);assert.equal(publication.hidden, true);
  }
  for (const event of h.events.filter(value => !['publish', 'publish-canvas'].includes(value.kind))) {
    assert.equal(event.applying, true, `${event.kind} remains inside the native restore`);
    assert.equal(event.available, false);
  }
}

for (const owner of restoreCases) {
  test(`${owner.name}: native render is fenced, terminal publication restores the live Prototype model`, () => {
    const h = harness(), snapshot = owner.prepare(h);
    const foreignNode = h.documents.get('foreign'), foreignPage = h.env.pageById.get('page-b');
    const foreignNodeValue = clone(foreignNode), foreignPageValue = clone(foreignPage);
    h.resetEvents();assert.equal(h.env.restoreLocalHistorySnapshot(snapshot), true);
    owner.assertOwned(h);assertSettled(h);
    assert.deepEqual(h.documents.get('foreign'), foreignNodeValue);assert.deepEqual(h.env.pageById.get('page-b'), foreignPageValue);
    assert.deepEqual(h.env.currentPage().privatePage, { retain: 'page-owned' });
    assert.deepEqual(h.documents.get('shape').custom, { retain: ['source'] });
    if (snapshot.kind) {
      assert.strictEqual(h.documents.get('foreign'), foreignNode);assert.strictEqual(h.env.pageById.get('page-b'), foreignPage);
    }
  });
  test(`${owner.name}: nonpersistent restore still publishes settled records`, () => {
    const h = harness(), snapshot = owner.prepare(h);h.resetEvents();
    assert.equal(h.env.restoreLocalHistorySnapshot(snapshot, { persist: false }), true);
    owner.assertOwned(h);assertSettled(h);
    assert.equal(h.events.some(event => event.kind === 'persist' || event.kind.startsWith('mirror-')), false);
  });
  test(`${owner.name}: readonly nonpersistent restore publishes inspectable Inspector and Canvas without granting writes`, () => {
    const h = harness(), snapshot = owner.prepare(h);h.editable(false);
    h.env.window.FigmaViewerSessionAccess.role = 'viewer';h.env.window.FigmaViewerSessionAccess.mode = 'readonly';
    h.documentClasses.add('viewer-mode-readonly');h.resetEvents();
    assert.equal(h.env.restoreLocalHistorySnapshot(snapshot, { persist: false, render: false }), true);
    owner.assertOwned(h);assertSettled(h, { rendered: false });
    assert.equal(h.publications.at(-1).editable, false);assert.equal(h.canvasPublications.at(-1).editable, false);
    assert.equal(h.events.some(event => event.kind === 'persist' || event.kind.startsWith('mirror-')), false);
  });
  test(`${owner.name}: a persistence throw relinquishes applying and publishes actual installed ownership`, () => {
    const h = harness(), snapshot = owner.prepare(h), error = new Error(`persist ${owner.name}`);
    const foreignUndo = { label: 'foreign undo' }, foreignRedo = { label: 'foreign redo' };
    h.localHistory.undo.push(foreignUndo);h.localHistory.redo.push(foreignRedo);
    h.faults.throwAt = 'persist';h.faults.error = error;h.resetEvents();
    assert.throws(() => h.env.restoreLocalHistorySnapshot(snapshot), caught => caught === error);
    owner.assertOwned(h);assertSettled(h, { rendered: false });
    assert.deepEqual(h.localHistory.undo, [foreignUndo]);assert.deepEqual(h.localHistory.redo, [foreignRedo]);
    assert.equal(h.localHistory.suppressRecordDepth, 0);
  });
  if (owner.name !== 'effect-style compact') {
    test(`${owner.name}: render:false exits publish once after applying clears`, () => {
      const h = harness(), snapshot = owner.prepare(h);h.resetEvents();
      assert.equal(h.env.restoreLocalHistorySnapshot(snapshot, { render: false, persist: false }), true);
      owner.assertOwned(h);assertSettled(h, { rendered: false });assert.equal(h.publications.length, 1);
      assert.equal(h.events.some(event => ['inspector', 'canvas', 'sidebar', 'sidebar-panel', 'toolbar', 'full-render', 'dev-chrome'].includes(event.kind)), false);
    });
  }
}

test('real full Custom Undo/Redo settles the exact device records before the final island publication', () => {
  const h = harness(), original = clone(h.env.currentPage());
  const undo = h.env.createLocalHistorySnapshot('Custom device', { historyDomain: 'inspector-prototype' });
  const edited = customPage(original, 1440, 900, 'PORTRAIT');
  h.env.data.pages[0] = edited;h.env.pageById.set(edited.id, edited);h.localHistory.undo.push(undo);
  h.resetEvents();assert.equal(h.env.undoLocalHistory(), true);assertSettled(h);
  assert.deepEqual(h.env.currentPage(), original);assert.deepEqual(h.visible().settings, prototypeDeviceSettings(original));
  assert.equal(h.visible().settings.width, 640);assert.equal(h.visible().settings.height, 480);
  assert.equal(h.localHistory.undo.length, 0);assert.equal(h.localHistory.redo.length, 1);
  assert.deepEqual(h.localHistory.redo[0].pages[0], edited);
  h.resetEvents();assert.equal(h.env.redoLocalHistory(), true);assertSettled(h);
  assert.deepEqual(h.env.currentPage(), edited);assert.deepEqual(h.visible().settings, prototypeDeviceSettings(edited));
  assert.equal(h.visible().settings.width, 1440);assert.equal(h.visible().settings.height, 900);
  assert.equal(h.visible().settings.orientation, 'PORTRAIT');
  assert.equal(h.localHistory.undo.length, 1);assert.equal(h.localHistory.redo.length, 0);
});

test('Page compact removes only absent owned background fields and settles after a Page switch', () => {
  const h = harness(), page = h.env.currentPage(), settings = prototypeDeviceSettings(page), node = h.documents.get('shape');
  h.state.pageId = 'page-b';h.resetEvents();
  assert.equal(h.env.restoreLocalHistorySnapshot({ kind: 'page-background', pageId: page.id, background: {} }), true);
  assert.equal(Object.hasOwn(page, 'backgroundColor'), false);assert.equal(Object.hasOwn(page, 'backgroundVisible'), false);
  assert.strictEqual(h.env.currentPage(), page);assert.strictEqual(h.documents.get('shape'), node);
  assert.deepEqual(prototypeDeviceSettings(page), settings);assertSettled(h);
  assert.deepEqual(h.events.find(event => event.kind === 'switch-page').detail, { persist: false, render: false });
});

for (const [kind, fault] of [['document-node-changes', 'branchReject'], ['effect-style-selection', 'selectionReject']]) {
  test(`${kind}: rejected installation settles without pretending a record or durable restore happened`, () => {
    const h = harness(), owner = restoreCases.find(value => value.name.startsWith(kind === 'document-node-changes' ? 'document compact' : 'effect-style'));
    const snapshot = owner.prepare(h), record = h.documents.get('shape');h.faults[fault] = true;h.resetEvents();
    assert.equal(h.env.restoreLocalHistorySnapshot(snapshot), false);assert.strictEqual(h.documents.get('shape'), record);
    assertSettled(h, { rendered: false });assert.equal(h.events.some(event => event.kind === 'persist'), false);
    assert.equal(h.publications.length, 1);
  });
}

test('render throw settles and publishes the current installed full record rather than erasing it', () => {
  const h = harness(), owner = restoreCases.at(-1), snapshot = owner.prepare(h), error = new Error('renderer failed');
  h.faults.throwAt = 'inspector';h.faults.error = error;h.resetEvents();
  assert.throws(() => h.env.restoreLocalHistorySnapshot(snapshot), caught => caught === error);
  owner.assertOwned(h);assertSettled(h);assert.ok(h.events.some(event => event.kind === 'persist'));
});

test('terminal publisher failure occurs after applying is relinquished and keeps native restored records', () => {
  const h = harness(), owner = restoreCases.at(-1), snapshot = owner.prepare(h), error = new Error('publisher failed');
  h.faults.publisherThrow = true;h.faults.error = error;h.resetEvents();
  assert.throws(() => h.env.restoreLocalHistorySnapshot(snapshot, { render: false, persist: false }), caught => caught === error);
  owner.assertOwned(h);assert.equal(h.localHistory.applying, false);assert.equal(h.publications.length, 1);
  assert.equal(h.publications[0].available, true);assert.deepEqual(h.publications[0].page, h.env.currentPage());
  assert.deepEqual(h.canvasPublications, [], 'The preceding Inspector sink failure aborts subsequent publication');
});

test('Canvas publisher failure occurs after both owners settle and preserves the native restored complete records', () => {
  const h = harness(), owner = restoreCases.at(-1), snapshot = owner.prepare(h), error = new Error('Canvas publisher failed');
  const undo = { label: 'retained undo' }, redo = { label: 'retained redo' };
  h.localHistory.undo.push(undo);h.localHistory.redo.push(redo);
  h.faults.canvasPublisherThrow = true;h.faults.error = error;h.resetEvents();
  assert.throws(() => h.env.restoreLocalHistorySnapshot(snapshot, { render: false, persist: false }), caught => caught === error);
  owner.assertOwned(h);assertSettled(h, { rendered: false });
  assert.deepEqual(h.localHistory.undo, [undo]);assert.deepEqual(h.localHistory.redo, [redo]);
});

test('coordinator veto leaves Undo/Redo ownership, records and publications untouched', () => {
  const h = harness(), snapshot = h.env.createLocalHistorySnapshot('retained');h.localHistory.undo.push(snapshot);
  const node = h.documents.get('shape'), page = h.env.currentPage();h.faults.transitionVeto = true;h.resetEvents();
  assert.equal(h.env.restoreLocalHistorySnapshot(snapshot), false);assert.equal(h.env.undoLocalHistory(), false);
  h.localHistory.redo.push(snapshot);assert.equal(h.env.redoLocalHistory(), false);
  assert.deepEqual(h.localHistory.undo, [snapshot]);assert.deepEqual(h.localHistory.redo, [snapshot]);
  assert.strictEqual(h.documents.get('shape'), node);assert.strictEqual(h.env.currentPage(), page);
  assert.equal(h.localHistory.applying, false);assert.deepEqual(h.events, []);assert.deepEqual(h.publications, []);assert.deepEqual(h.canvasPublications, []);
});

for (const [name, argument] of [
  ['restoreDevModeReadyHistorySnapshot', { changes: [] }],
  ['restoreEffectStyleSelectionHistorySnapshot', { changes: [{ owner: 'document', targetId: 'missing', before: { id: 'missing' } }] }],
  ['restoreLocalObjectsHistorySnapshot', null],
  ['restoreDocumentNodeChangesHistorySnapshot', { changes: [{ nodeId: 'missing', before: { id: 'missing' } }] }],
  ['restorePageBackgroundHistorySnapshot', { pageId: 'missing', background: {} }],
  ['restoreLocalHistorySnapshot', null],
]) {
  test(`${name}: invalid preflight does not acquire or publish a restore owner`, () => {
    const h = harness();h.resetEvents();assert.equal(h.env[name](argument), false);
    assert.equal(h.localHistory.applying, false);assert.deepEqual(h.events, []);assert.deepEqual(h.publications, []);assert.deepEqual(h.canvasPublications, []);
  });
}

function selectionHarness() {
  const h = harness(), { env, state } = h, calls = [], faults = {}, token = Object.freeze({ receipt: 'native-scope' });
  state.prototypeInteractionEditor = { nodeId: 'shape', interactionId: 'interaction-a' };
  let operation;
  env.cancelInspectorSessionsBeforeTransition = () => { calls.push('cancel-sessions');return !faults.veto; };
  env.closePrototypeInteractionEditorFromControl = () => {
    calls.push('ordinary-close');if (faults.throwClose) throw faults.error;
    if (faults.closeFalse) return false;state.prototypeInteractionEditor = null;return true;
  };
  env.nativeInspectorPrototype = {
    capture() { calls.push('capture');return faults.noToken ? null : token; },
    isCurrent(value) { assert.strictEqual(value, token);return !faults.stale; },
    closeTransient(value, nextOperation) {
      calls.push('native-close');assert.strictEqual(value, token);operation = nextOperation;
      assert.ok(Object.isFrozen(operation));assert.strictEqual(operation.sectionToken, token);
      assert.equal(operation.signal.aborted, false);assert.equal(operation.isCurrent(), !faults.stale);
      faults.duringClose?.();if (faults.throwClose) throw faults.error;
      if (faults.closeFalse) return false;state.prototypeInteractionEditor = null;return true;
    },
    release(value) { assert.strictEqual(value, token);calls.push('release');assert.equal(operation.signal.aborted, true); },
  };
  const controller = createSelectionController(state, { beforeCommit: env.prepareInspectorPrototypeSelectionCommit,
    onCommit: () => calls.push('commit') });
  const foreign = { targetKind: 'doc', selectedId: 'foreign', selectedLayerTreeId: 'document:foreign',
    selectedLayerTreeIds: ['document:foreign'], layerKeyboardNavigationActive: true };
  return { ...h, calls, faults, token, controller, foreign, operation: () => operation };
}

test('real selection controller closes the old native editor before a keyboard-style different-primary commit', () => {
  const h = selectionHarness(), result = h.controller.commit(h.foreign);
  assert.equal(result.changed, true);assert.equal(h.state.selectedId, 'foreign');assert.equal(h.state.prototypeInteractionEditor, null);
  assert.deepEqual(h.calls, ['cancel-sessions', 'capture', 'native-close', 'release', 'commit']);
  assert.equal(h.operation().signal.aborted, true);assert.equal(h.operation().isCurrent(), false);
});

for (const failure of ['veto', 'noToken', 'closeFalse', 'throwClose']) {
  test(`selection preflight ${failure} cannot commit a foreign selection and releases any captured native receipt`, () => {
    const h = selectionHarness(), before = h.controller.snapshot(), editor = h.state.prototypeInteractionEditor;
    h.faults[failure] = true;h.faults.error = new Error(failure);
    if (failure === 'throwClose') assert.throws(() => h.controller.commit(h.foreign), error => error === h.faults.error);
    else { const result = h.controller.commit(h.foreign);assert.equal(result.cancelled, true);assert.equal(result.changed, false); }
    assert.deepEqual(h.controller.snapshot(), before);assert.strictEqual(h.state.prototypeInteractionEditor, editor);
    assert.equal(h.calls.includes('commit'), false);
    assert.equal(h.calls.filter(value => value === 'release').length, ['closeFalse', 'throwClose'].includes(failure) ? 1 : 0);
    if (h.operation()) { assert.equal(h.operation().signal.aborted, true);assert.equal(h.operation().isCurrent(), false); }
  });
}

for (const matching of ['absent-editor', 'same-primary-cohort']) {
  test(`${matching}: real controller preserves the accepted cohort without closing a native receipt`, () => {
    const h = selectionHarness(), editor = h.state.prototypeInteractionEditor;
    if (matching === 'absent-editor') h.state.prototypeInteractionEditor = null;
    const selection = matching === 'absent-editor' ? h.foreign : { targetKind: 'doc', selectedId: 'shape',
      selectedLayerTreeId: 'document:shape', selectedLayerTreeIds: ['document:shape', 'document:foreign', 'local:local'] };
    const result = h.controller.commit(selection);assert.equal(result.changed, true);
    assert.deepEqual(h.calls, ['cancel-sessions', 'commit']);
    assert.strictEqual(h.state.prototypeInteractionEditor, matching === 'absent-editor' ? null : editor);
    assert.deepEqual(h.state.selectedLayerTreeIds, selection.selectedLayerTreeIds);
  });
}

for (const failure of ['success', 'closeFalse', 'throwClose']) {
  test(`unavailable Prototype route uses the ordinary native close (${failure}) before selection`, () => {
    const h = selectionHarness(), before = h.controller.snapshot();h.env.inspectorPrototypeAttached = false;
    h.faults[failure] = true;h.faults.error = new Error(failure);
    if (failure === 'throwClose') assert.throws(() => h.controller.commit(h.foreign), error => error === h.faults.error);
    else assert.equal(h.controller.commit(h.foreign).changed, failure === 'success');
    assert.deepEqual(h.calls, failure === 'success' ? ['cancel-sessions', 'ordinary-close', 'commit'] : ['cancel-sessions', 'ordinary-close']);
    if (failure !== 'success') assert.deepEqual(h.controller.snapshot(), before);
  });
}

test('a reentrant selection during native close cannot publish itself or let the older preflight commit afterward', () => {
  const h = selectionHarness(), before = h.controller.snapshot();let nested;
  h.faults.duringClose = () => { nested = h.controller.commit({ targetKind: 'page' }); };
  const result = h.controller.commit(h.foreign);assert.equal(nested.cancelled, true);assert.equal(result.cancelled, true);
  assert.deepEqual(h.controller.snapshot(), before);assert.equal(h.calls.includes('commit'), false);
  assert.equal(h.calls.filter(value => value === 'release').length, 1);
});

test('a foreign selection successor during native close stays authoritative rather than being overwritten', () => {
  const h = selectionHarness();h.faults.duringClose = () => {
    h.state.selectedId = 'page-a';h.state.selectedLayerTreeId = null;h.state.selectedLayerTreeIds = [];
  };
  const result = h.controller.commit(h.foreign);assert.equal(result.cancelled, true);
  assert.equal(h.state.selectedId, 'page-a');assert.equal(h.calls.includes('commit'), false);
  assert.equal(h.calls.filter(value => value === 'release').length, 1);
});

/** Observed record/history/storage ports around the complete native Close.
 * This verifies persisted snapshots rather than merely an in-memory cursor. */
function provisionalCloseHarness({ metadata = false, foreignHistory = false } = {}) {
  const page = { id: 'page', type: 'PAGE', topLevelIds: ['frame'] };
  const beforeNode = { id: 'frame', type: 'FRAME', pageId: page.id, parentId: page.id,
    privateFields: { retained: [1, 2, 3] }, prototypeInteractions: [] };
  const env = {
    state: { prototypeInteractionEditor: null, prototypeConnectionSelection: null, prototypeMatchingInteractionSelection: null },
    nodeById: new Map([['frame', clone(beforeNode)]]),
    initialNodeById: new Map([['frame', clone(beforeNode)]]), documentVersions: new Map([['frame', '1']]),
    localHistory: { applying: false, undo: [{ label: 'earlier undo', privateSnapshot: { full: true } }], redo: [{ label: 'earlier redo', privateSnapshot: { full: true } }] },
    prototypeProvisionalHistoryReceipts: new WeakMap(), snapshots: [], renders: [],
    inspectorPrototypeInteractionAuthority: createPrototypeInteractionAuthority(),
    inspectorPrototypeWriting: 0, inspectorPrototypeCancelPending: false, inspectorPrototypeCancelQueued: false,
    scopeContext: { scopeKey: 'file-a:0', documentId: 'document-a', actorKey: 'actor-a:0', pageId: page.id,
      routeKey: 'prototype:design:move', selectionKey: '["frame"]', generation: 1, permissionEpoch: 1,
      editorEpoch: 1, permissionKey: '["edit","design",false,true,false]', initialIdentity: 'initial-frame',
      variableRevision: 0, available: true, editable: true },
    provisionalPrototypeInteractionShouldRollback, closePrototypeInteractionEditorStateFromControl,
    playheadCommits: 0,
    commitPrototypePlayheadDraft() {
      env.playheadCommits++;if (env.state.prototypeInteractionEditor) delete env.state.prototypeInteractionEditor.playheadDraft;
    },
    currentPage: () => page, getInspectorPrototypeContext: () => env.scopeContext,
    paintAuxiliaryRecordVersion: () => '0',
    readInspectorPositionTarget(owner, id) {
      const record = owner === 'document' ? env.nodeById.get(id) : null;
      return record ? { record, version: env.documentVersions.get(id) } : null;
    },
    prepareInspectorSessionMutation: value => value.isCurrent(),
    prototypeInteractionById: (node, id) => node?.prototypeInteractions.find(item => item.id === id),
    renderInspector() { assert.equal(env.inspectorPrototypeWriting, 0);env.renders.push('inspector'); },
    renderDesignFlyouts() { assert.equal(env.inspectorPrototypeWriting, 0);env.renders.push('flyouts'); }, renderCanvas: noop,
    persistLocalScene() { env.snapshots.push(clone({ node: env.nodeById.get('frame'), undo: env.localHistory.undo, redo: env.localHistory.redo })); },
    mutatePrototypeInteractions(id, label, update, options) {
      const before = env.nodeById.get(id), after = { ...clone(before), prototypeInteractions: update(clone(before.prototypeInteractions)) };
      const receipt = options.inspectorMutationMetadata;
      const afterVersion = String(Number(env.documentVersions.get(id)) + 1);
      const plans = [{ owner: 'document', id, before, after, afterVersion }];
      if (receipt && (!receipt.isCurrent() || !receipt.prepareInstall(plans))) return false;
      if (options.history !== false) { env.localHistory.undo.push({ label, node: clone(before) }); env.localHistory.redo = []; }
      env.nodeById.set(id, after);env.documentVersions.set(id, afterVersion);
      if (receipt && !receipt.acknowledgeInstall(plans)) return false;
      env.persistLocalScene();return true;
    },
  };
  for (const name of ['captureLocalHistoryCursor', 'restoreLocalHistoryCursor', 'inspectorPrototypeInteractionScopeKey',
    'readMotionCatalog', 'deferPrototypeInteractionUi', 'withInspectorPrototypeWrite', 'closePrototypeInteractionEditorFromControl'])
    env[name] = Function('env', `with (env) { ${viewerFunctionSource(source, name)};return ${name}; }`)(env);
  const nativePort = name => Function('env', `with (env) { return (${viewerFactoryPortSource(source,
    'createInspectorPrototypeReactAdapter', name)}); }`)(env);
  const readSource = createInspectorPrototypeNativeSource({ currentPage: env.currentPage,
    selectedInspectorSelectionModel() {
      const record = env.nodeById.get('frame'), entry = { owner: 'document', sourceId: record.id,
        treeId: 'document:frame', record, inspectorNode: record };
      return { entries: [entry], primary: entry, isMulti: false };
    },
    getNodeById: id => env.nodeById.get(id) || null,
    getInitialNodeById: id => env.initialNodeById.get(id) || null,
    getPageNodeIds: id => id === page.id ? ['frame'] : [],
    getChildrenById: id => id === page.id ? ['frame'] : [],
    getInteractionEditor: () => env.state.prototypeInteractionEditor,
    getScopeKey: () => JSON.stringify(env.getInspectorPrototypeContext()),
    readInspectorPositionTarget: env.readInspectorPositionTarget,
    paintAuxiliaryRecordVersion: env.paintAuxiliaryRecordVersion,
    readInteractionCatalog({ editor, getNodeById }) {
      return { authorityKey: env.inspectorPrototypeInteractionAuthority.observe(editor, env.inspectorPrototypeInteractionScopeKey()),
        animationRevision: env.readMotionCatalog(getNodeById).animationRevision, navigationIds: ['frame'], variantIds: [], scrollIds: [],
        videoIds: [], animationIds: [], negativeIds: [] };
    },
  });
  const adapter = createInspectorPrototypeReactAdapter({ getContext: env.getInspectorPrototypeContext, readSource,
    project: () => ({ visible: true, editable: env.scopeContext.editable, interaction: null }),
    executeNative: () => false, closeTransient: nativePort('closeTransient'), layout: noop,
    withWrite: env.withInspectorPrototypeWrite, readDeferredSourceRecord: nativePort('readDeferredSourceRecord'),
    deferredUiContextCurrent: nativePort('deferredUiContextCurrent'),
    deferredInteractionCatalogCurrent: nativePort('deferredInteractionCatalogCurrent') });
  const baseline = clone({ node: beforeNode, undo: env.localHistory.undo, redo: env.localHistory.redo });
  const cursor = env.captureLocalHistoryCursor(), undoBefore = [...env.localHistory.undo], redoBefore = env.localHistory.redo;
  const interaction = { id: 'provisional', event: { interactionType: 'ON_CLICK' }, actions: [], stateManagementVersion: 1 };
  env.nodeById.set('frame', { ...clone(beforeNode), prototypeInteractions: [interaction] });
  env.localHistory.undo.push({ label: 'add prototype interaction', node: clone(beforeNode) }); env.localHistory.redo = [];
  env.prototypeProvisionalHistoryReceipts.set(cursor, { undoBefore, redoBefore, undoAfter: [...env.localHistory.undo], redoAfter: env.localHistory.redo });
  env.state.prototypeInteractionEditor = { nodeId: 'frame', interactionId: interaction.id, provisional: true, provisionalHistoryCursor: cursor };
  if (foreignHistory) env.localHistory.undo.push({ label: 'foreign action', privateSnapshot: { neverTruncate: true } });
  return { env, baseline, adapter, close() {
    if (!metadata) return env.closePrototypeInteractionEditorFromControl();
    const token = adapter.capture();assert.ok(token, 'Capture the exact open source and native authority');
    const abort = new AbortController(), operation = Object.freeze({ sectionToken: token, signal: abort.signal,
      isCurrent: () => adapter.isCurrent(token) });
    try { return adapter.closeTransient(token, operation); }
    finally { abort.abort();adapter.release(token); }
  } };
}

test('ordinary native provisional Close persists the restored complete Undo/Redo cursor after removal persistence', () => {
  const h = provisionalCloseHarness(); assert.equal(h.env.closePrototypeInteractionEditorFromControl(), true);
  assert.deepEqual(h.env.snapshots.at(-1), h.baseline, 'A reload reads the restored complete records and both history stacks');
  assert.equal(h.env.snapshots.length, 2, 'Removal then cursor restoration each reach storage');
  assert.equal(h.env.state.prototypeInteractionEditor, null); assert.deepEqual(h.env.renders, ['inspector', 'flyouts']);
});

test('captured native provisional Close persists the exact owned history receipt and all unrelated record fields', () => {
  const h = provisionalCloseHarness({ metadata: true });assert.equal(h.close(), true);
  assert.deepEqual(h.env.snapshots.at(-1), h.baseline); assert.equal(h.env.snapshots.length, 2);
  assert.equal(h.env.state.prototypeInteractionEditor, null);
});

test('captured native provisional Close cannot truncate a foreign full-history successor', () => {
  const h = provisionalCloseHarness({ metadata: true, foreignHistory: true }), before = clone(h.env.localHistory.undo);
  assert.equal(h.close(), true);
  assert.deepEqual(h.env.localHistory.undo, before); assert.deepEqual(h.env.snapshots.at(-1).undo, before);
  assert.equal(h.env.snapshots.length, 1, 'Foreign history is preserved after removing only the provisional interaction');
  assert.deepEqual(h.env.nodeById.get('frame'), h.baseline.node);
});

test('expired Close metadata cannot remove records, persist or retire its foreign editor', () => {
  const h = provisionalCloseHarness({ metadata: true }), before = clone(h.env.nodeById.get('frame')), editor = h.env.state.prototypeInteractionEditor;
  assert.equal(h.env.closePrototypeInteractionEditorFromControl({ isCurrent: () => false }), false);
  assert.deepEqual(h.env.nodeById.get('frame'), before); assert.equal(h.env.snapshots.length, 0);
  assert.equal(h.env.state.prototypeInteractionEditor, editor); assert.deepEqual(h.env.renders, []);
});

test('captured Close rejects a foreign native playhead draft without committing it or removing its provisional record', () => {
  const h = provisionalCloseHarness({ metadata: true }), before = clone(h.env.nodeById.get('frame'));
  const editor = h.env.state.prototypeInteractionEditor;editor.playheadDraft = { value: 'foreign native draft' };
  assert.equal(h.close(), false);assert.equal(h.env.playheadCommits, 0);
  assert.strictEqual(h.env.state.prototypeInteractionEditor, editor);assert.deepEqual(h.env.nodeById.get('frame'), before);
  assert.equal(h.env.snapshots.length, 0);assert.deepEqual(h.env.renders, []);
});

test('ordinary Close rejects an unleased native playhead draft without record, history, storage or opening changes', () => {
  const h = provisionalCloseHarness(), editor = h.env.state.prototypeInteractionEditor;
  editor.playheadDraft = { value: 'unleased native draft' };
  const before = clone({ node: h.env.nodeById.get('frame'), undo: h.env.localHistory.undo, redo: h.env.localHistory.redo });
  assert.equal(h.close(), false);assert.equal(h.env.playheadCommits, 0);
  assert.deepEqual({ node: h.env.nodeById.get('frame'), undo: h.env.localHistory.undo, redo: h.env.localHistory.redo }, before);
  assert.deepEqual(h.env.snapshots, []);assert.deepEqual(h.env.renders, []);
  assert.strictEqual(h.env.state.prototypeInteractionEditor, editor);
});
