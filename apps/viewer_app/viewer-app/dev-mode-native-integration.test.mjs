import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { parseAst } from 'rolldown/parseAst';
import { viewerFunctionSource, viewerFactoryPortSource } from './viewer-function-test-support.mjs';
import { createDevModeNativeAdapter } from './dev-mode-native-adapter.js';
import { createSelectionController } from '../state/selection-controller.js';
import { createSelectionStateUtils } from './selection-state-utils.js';
import { createInspectorSessionCoordinator } from './inspector-session-coordinator.js';
import { createClipboardTextController } from './clipboard-text-controller.js';
import { readDevModeInspectorPresentation } from './dev-mode-presentation.js';
import { calculateDevModePluginResult } from './dev-mode-plugin-result.js';
import { devModeSelectionColors, devModeCodeText } from './dev-mode-inspector.js';
import { nodeDevModeCompleted } from './frame-ready-dev-controls.js';
import { devModeHandoffRevisionInfo, buildDevModeHandoffLink } from './dev-mode-handoff.js';
import { createCapturedExportOperation, exportOperationIsCurrent } from './export-operation.js';
import { buildSelectionExportPlan } from './export-selection-utils.js';
import { canonicalExportFormat } from './export-job-utils.js';
import { localExportScaleValue, localExportPixelSize, sanitizeDownloadFilename } from './export-utils.js';
import { createInspectorFrameReactAdapter } from './inspector-frame-react-adapter.js';

// All main functions and factory ports are sliced by AST endpoints. Selection
// receipts come from the shipped controller and installed onCommit callback;
// neither a copied receipt grammar nor a canned true native ACK is used.
const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const native = (name, env) => Function('env', `with(env){ ${viewerFunctionSource(source, name)};return ${name}; }`)(env);
const port = (factory, name, env) => Function('env', `with(env){return (${viewerFactoryPortSource(source, factory, name)});}`)(env);
const ui = Object.freeze({ view: 'code', language: 'css', unit: 'px', query: '' });
const deferred = () => { let resolve, reject;const promise = new Promise((a, b) => { resolve = a;reject = b; });return { promise, resolve, reject }; };
const { outputFiles } = await build({ stdin: { contents: "export {createInspectorFrameStore} from './src/features/inspector-frame/store';",
  resolveDir: fileURLToPath(new URL('..', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createInspectorFrameStore } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

let selectionOnCommitSource;
function selectionOnCommit(env) {
  if (selectionOnCommitSource) return Function('env', `with(env){return (${selectionOnCommitSource});}`)(env);
  const stack = [parseAst(source)], callbacks = [];
  while (stack.length) {
    const value = stack.pop();if (!value || typeof value !== 'object') continue;
    if (value.type === 'CallExpression' && value.callee?.name === 'createSelectionController') {
      for (const property of value.arguments[1]?.properties || []) {
        if (property.key?.name === 'onCommit') callbacks.push(property);
      }
    }
    for (const child of Object.values(value)) {
      if (Array.isArray(child)) stack.push(...child);
      else if (child && typeof child === 'object') stack.push(child);
    }
  }
  assert.equal(callbacks.length, 1, 'one actual installed selection onCommit');
  const property = callbacks[0];
  const callback = property.method ? `function ${source.slice(property.start, property.end)}`
    : source.slice(property.value.start, property.value.end);
  selectionOnCommitSource = callback;
  return Function('env', `with(env){return (${callback});}`)(env);
}

function fixture({ readonly = false, sidebarTab = 'layers' } = {}) {
  const page = { id: 'page', type: 'CANVAS', name: 'Page', privatePage: { keep: 1 } };
  const style = { id: 'style', type: 'STYLE', name: 'Primary', paints: [{ type: 'SOLID', color: '#0D99FF' }], privateStyle: 'keep' };
  const a = { id: 'a', pageId: page.id, parentId: page.id, type: 'FRAME', name: 'Alpha', width: 160, height: 48,
    devModeReady: true, fillStyleRef: style.id, fills: [{ type: 'SOLID', color: '#0D99FF' }], strokeWeight: 2,
    exportSettings: [{ format: 'PNG', imageResampling: 'Basic' }], privateNode: { keep: ['whole', 'record'] },
    codeConnect: { componentName: 'Button', importPath: '@ui/button' } };
  const b = { ...structuredClone(a), id: 'b', name: 'Beta', devModeCompleted: true };
  const child = { id: 'child', pageId: page.id, parentId: b.id, type: 'VECTOR', name: 'Icon', width: 10, height: 10, privateChild: true };
  const local = { id: 'local', pageId: page.id, kind: 'rectangle', name: 'Local', width: 33, height: 44, privateLocal: 'keep' };
  const nodeById = new Map([[page.id, page], [style.id, style], [a.id, a], [b.id, b], [child.id, child]]);
  const locals = new Map([[local.id, local]]), versions = new WeakMap([...nodeById.values(), local].map(value => [value, 1]));
  const writes = [], downloads = [], hints = [], menus = [], publications = [], commits = [], cancellationRequests = [];
  let actorEpoch = 1, current = page, afterSurface = null, clipboard = null, raster = null;
  const state = { pageId: page.id, selectedId: a.id, selectedLayerTreeId: a.id, selectedLayerTreeIds: [a.id],
    layerSelectionAnchorId: a.id, activeLocalObjectId: null, visibleTreeIds: [a.id, b.id, child.id],
    activeToolbarMode: 'handoff', sidebarMode: 'file', sidebarTab, activeTool: 'move', activeMoveTool: 'move',
    vectorEditNodeId: null, localVectorEditObjectId: null, draftObject: null, designSectionsOpen: {},
    pageSwitchSettling: false, uiMinimized: false, sidebarFileColorProfile: 'srgb' };
  const env = { state, nodeById, pageNodeIds: new Map([[page.id, [a.id, b.id, child.id]]]),
    childrenById: new Map([[page.id, [a.id, b.id]], [b.id, [child.id]]]),
    viewerContext: { me: { id: 'actor' }, documentId: 'doc', manifestUrl: '/manifest.json', role: readonly ? 'viewer' : 'editor', readonly },
    branching: { activeId: '' }, prototypePlayerSurface: false, devModeReady: false, devModeInspectorAttached: true,
    nativeDevMode: null, devModeUiWrite: null, devModeUiSources: new WeakSet(), devModeUiReceipts: new WeakSet(), devModeSelectionReceipts: new WeakSet(),
    devModePrivatePluginResult: null, devModePrivatePluginSource: null, devModePluginRouteTransfer: null,
    inspectorPositionEpoch: 1, inspectorAppearanceEpoch: 1, inspectorPositionWriting: 0, inspectorPositionTransitioning: false,
    inspectorPositionUi: null, inspectorPositionTransactions: null, pageSwitchSettleToken: 1, documentContentRevision: 1,
    applyingRealtimeUpdate: false, variableDefinitionRevision: 1, localHistory: { undo: [{ id: 'history', unknown: { keep: true } }], redo: [], applying: false, suppressRecordDepth: 0 },
    versionHistory: { open: false, serverRecords: [], serverHeadSeq: 1 }, devModeHandoffVersionIds: new Map(),
    inspectorExportRunning: false, inspectorExportOperation: null, initialRenderCompleted: false, contextMenuPresentationReady: true,
    window: { location: { href: 'http://127.0.0.1:9999/design/?doc=doc', search: '?doc=doc' },
      FigmaViewerComments: { service: { getScopeEpoch: () => actorEpoch } },
      FigmigEditorUI: { isSidebarFindVisible: () => false, connectDevMode: engine => { env.connected = engine; },
        publishDevMode: () => { publications.push(env.nativeDevMode?.read(ui)); }, cancelInspectorFrameInteractions() {} } },
    document: { body: { dataset: { documentRevision: '1' } }, getElementById: id => ({ id }) },
    layersPresentation: { glyph: () => ({ kind: 'static', key: 'frame' }) }, layerIconClass: node => `layer-icon--${node.type.toLowerCase()}`,
    currentPage: () => current, paintAuxiliaryRecordVersion: record => versions.get(record) || 0,
    readInspectorPositionTarget: (owner, id) => { const record = (owner === 'document' ? nodeById : locals).get(id);return { record, version: versions.get(record) || 0 }; },
    resolveStyleNode: ref => nodeById.get(typeof ref === 'string' ? ref : ref?.id),
    selectedInspectorSelectionModel: () => {
      const entries = state.activeLocalObjectId ? [{ owner: 'local', sourceId: state.activeLocalObjectId, record: locals.get(state.activeLocalObjectId),
        inspectorNode: { ...structuredClone(locals.get(state.activeLocalObjectId)), sourceLocalObjectId: state.activeLocalObjectId } }]
        : state.selectedLayerTreeIds.map(id => ({ owner: 'document', sourceId: id, record: nodeById.get(id), inspectorNode: structuredClone(nodeById.get(id)) }));
      return { entries, primary: entries[0], isMulti: entries.length > 1 };
    },
    selectedLocalInspectorTarget: () => null, selectedNode: () => nodeById.get(state.selectedId), inspectorNodeForDocumentNode: value => value,
    inspectorUiValue: () => ({ tab: 'design', devTab: env.devTab || 'inspect' }),
    contextMenuIdentity: value => value?.id || '',
    readDevModeInspectorPresentation, calculateDevModePluginResult, devModeSelectionColors, nodeDevModeCompleted,
    devModeHandoffRevisionInfo, buildDevModeHandoffLink, createDevModeNativeAdapter,
    localObjectForId: id => locals.get(id), localObjectIdFromLayerTreeId: id => id.startsWith('local:') ? id.slice(6) : null,
    localObjectLookupForPage: () => locals, localObjectSelectableForMove: () => true, documentNodeSelectableForMove: () => true,
    layerTreeLocalId: id => `local:${id}`, clearSelectionHitCycle() {}, expandSelectionTrail() {}, expandLayerSelectionTrail() {}, seedExpanded() {},
    resetComponentVariantMultiEditState() {}, endInspectorMutationPreview() {}, setAutoLayoutHover() {}, rememberTextToolTypography() {},
    syncViewerLocationFromSelection() {}, syncCanvasApplicationAccessibilityTarget() {}, cancelCanvasTransformPointerSessions() {},
    returnToMoveToolAfterCreation() { state.localVectorEditObjectId = null;state.activeTool = 'move';state.activeMoveTool = 'move'; },
    selectComponentVariantMultiEditSource: () => false, componentVariantMultiEditSetIdForNode: () => null,
    focusCanvasApplicationTarget() {}, publishScenePerformanceAuditSnapshot() {},
    flashToolHint: message => hints.push(message), console: { warn() {} },
    layerContextMenuItemsForTreeNode: node => [{ id: node.id, action: 'inspect' }], layerContextMenuItems: node => [{ id: node.id, action: 'inspect' }],
    contextMenuUi: { open(x, y, items, options) { menus.push({ x, y, items, options });return true; } },
    viewerSessionAllowsMutation: () => !env.viewerContext.readonly,
    createCapturedExportOperation, exportOperationIsCurrent, buildSelectionExportPlan, canonicalExportFormat,
    localExportScaleValue, localExportPixelSize, sanitizeDownloadFilename,
    exportSettingsOwnerForSource: value => value, createDefaultExportSetting: value => ({ format: 'PNG', constraintValue: 1, ...value }),
    designExportScaleFactor: () => 1,
    buildCurrentFrameExportPayload: value => ({ svgMarkup: '<svg><rect width="160" height="48"/></svg>', target: { name: value.name, width: value.width, height: value.height } }),
    rasterizeSvgMarkupToBlob: () => raster ? raster.promise : Promise.resolve(new Blob(['actual raster port bytes'], { type: 'image/png' })),
    triggerBlobDownload(blob, filename) { downloads.push({ blob, filename });return true; },
  };
  const names = ['activeDevModeInspectorNode', 'devModeSelectionIdentity', 'devModeContext', 'readDevModeReadyPresentation',
    'readDevModeSnapshot', 'captureDevModeUiSource', 'devModeUiSourceCurrent', 'devModeReadySelectionNoop', 'runDevModeUiCommand', 'publishDevMode',
    'devModeColorClipboardText', 'nodeDevModeReady', 'nodeSupportsDevModeReadyBadge', 'pageReadyDevModeNodes',
    'fileHeaderContextKey', 'motionAuthoringHistoryCursor', 'motionAuthoringHistoryCursorCurrent',
    'cancelInspectorPositionBeforeTransition', 'prepareInspectorPrototypeSelectionCommit', 'focusDocumentSelection',
    'navigateLayerTreeSelection', 'openContextMenu', 'currentDocumentRevision', 'devModeReadyNodeLink',
    'revisionPinnedDevModeReadyNodeLink', 'copyRevisionPinnedDevModeLink', 'createInspectorExportOperation',
    'runSelectedNodeExport', 'exportNodeWithSetting', 'downloadCurrentFrame'];
  for (const name of names) env[name] = native(name, env);
  const clipboardController = createClipboardTextController({ navigatorApi: { clipboard: { async writeText(value) { writes.push(value);if (clipboard) await clipboard.promise; } } }, ownerDocument: null });
  env.copyTextToClipboard = clipboardController.copyTextToClipboard;
  env.inspectorSessions = createInspectorSessionCoordinator();
  env.inspectorSessions.register('position', { interactionId: () => null, writing: () => env.inspectorPositionWriting > 0,
    requestCancel() { cancellationRequests.push('position'); }, cancel: env.cancelInspectorPositionBeforeTransition });
  env.cancelInspectorSessionsBeforeTransition = () => env.inspectorSessions.beforeTransition();
  const onCommit = selectionOnCommit(env);
  env.selectionController = createSelectionController(state, { beforeCommit: env.prepareInspectorPrototypeSelectionCommit,
    onCommit(result) { commits.push(result);onCommit(result); } });
  env.buildLayerTreeForPage = () => ({ byId: new Map([...nodeById.values()].filter(node => node.pageId === page.id)
    .map(node => [node.id, { ...node, layerSelectionKind: 'document', layerSelectionTargetId: node.id }])) });
  const noop = () => {};
  const selection = createSelectionStateUtils({ ...env, el: {}, selectionController: env.selectionController,
    renderSidebarPanel: noop, updateLayerSelectionDom: noop, publishAdjacentSidebarSelection: noop, renderQuickToolbar: noop,
    refreshSelectionChromeFast: () => true, renderInspector: () => { afterSurface?.(); }, renderCanvas: noop,
    prepareMixedSelectionCommit: port('createSelectionStateUtils', 'prepareMixedSelectionCommit', env),
    clearEditorSelectionCommand: () => { const result = env.selectionController.commit({ targetKind: 'page' });return result.cancelled !== true; },
  });
  Object.assign(env, selection);
  env.publishDevMode();
  const engine = env.connected;
  const operation = () => { const abort = new AbortController();return { abort, value: { signal: abort.signal, isCurrent: () => !abort.signal.aborted } }; };
  const capture = (command, preferences = ui) => engine.capture(command, preferences, engine.context());
  return { env, state, page, a, b, child, local, style, nodeById, locals, versions, engine, writes, downloads, hints, menus, publications, commits, cancellationRequests,
    capture, operation, actor(value) { actorEpoch = value; }, variables(value) { env.variableDefinitionRevision = value; }, setPage(value) { current = value; },
    afterSurface(value) { afterSurface = value; }, clipboard(value) { clipboard = value; }, raster(value) { raster = value; },
    fullRecords: () => structuredClone({ nodes: [...nodeById], locals: [...locals], history: env.localHistory }) };
}

/** The actual shipped frame store/adapter/main ports—not a direct scalar tab
 * assignment—cross beforeRouteChanged -> coordinator -> native Position cancel.
 * DOM/render endpoints are inert; the canonical cancellation and route owners
 * execute in full, including their real UI revision/context guard. */
function attachInspectorFrame(f) {
  const { env, state } = f, store = createInspectorFrameStore(), calls = [];
  Object.assign(env.window.FigmigEditorUI, {
    connectInspectorFrame: engine => store.getState().connect(engine),
    readInspectorUi: () => store.getState().readUi(), changeInspectorUi: (patch, options) => store.getState().changeUi(patch, options),
    publishInspectorFrame: () => store.getState().publish(), publishInspectorFrameLayout: () => store.getState().publishLayout(),
    cancelInspectorFrameInteractions: () => store.getState().cancelInteractions(),
  });
  Object.assign(env, { inspectorFramePresentationReady: true, inspectorFrameConnected: true,
    minimizedInspectorExpanded: () => false, minimizedInspectorCompactSelected: () => false,
    inspectorWidthBounds: () => ({ min: 240, max: 500 }),
    cancelPrototypeCanvasConnectionDrag: () => { calls.push('prototype-drag'); },
    commentsUi: { isComposing: () => false }, initializeInspectorModules: () => ({ core: { invalidateInspector() {} } }),
    renderInspector: () => { calls.push('inspector');env.publishDevMode(); }, renderQuickToolbar() {}, renderCanvas() {},
    CustomEvent: class { constructor(type) { this.type = type; } },
    resizeInspectorLayout() {}, renderDesignFlyouts() {},
  });
  state.inspectorWidth = 280;
  env.window.dispatchEvent = event => calls.push(event.type);
  for (const name of ['inspectorUiValue', 'cancelInspectorSessionsBeforeTransition', 'clearPrototypeInspectorInteraction',
    'prepareInspectorFrameRouteChanged', 'commitInspectorFrameRouteChanged', 'inspectorRouteChanged',
    'renderPrototypeCanvasAfterInspectorTabChange', 'setInspectorTab']) env[name] = native(name, env);
  env.inspectorFrameUi = createInspectorFrameReactAdapter({
    getContext: port('createInspectorFrameReactAdapter', 'getContext', env),
    initialUi: port('createInspectorFrameReactAdapter', 'initialUi', env),
    getPresentation: port('createInspectorFrameReactAdapter', 'getPresentation', env),
    getLayout: port('createInspectorFrameReactAdapter', 'getLayout', env),
    beforeRouteChanged: port('createInspectorFrameReactAdapter', 'beforeRouteChanged', env),
    routeChanged: port('createInspectorFrameReactAdapter', 'routeChanged', env), resize: port('createInspectorFrameReactAdapter', 'resize', env),
    scrolled: port('createInspectorFrameReactAdapter', 'scrolled', env), editorUi: env.window.FigmigEditorUI,
  });
  return { store, calls };
}

test('actual publication installs one generic adapter and exposes frozen scalar native projection only', () => {
  const f = fixture(), before = f.fullRecords(), snapshot = f.engine.read(ui);
  assert.equal(f.env.nativeDevMode, f.engine);assert.equal(f.publications.length, 1);
  f.env.publishDevMode();assert.equal(f.env.nativeDevMode, f.engine);assert.equal(f.publications.length, 2);
  assert.equal(snapshot.inspector.code, devModeCodeText(f.a, 'css', 'px'));
  assert.deepEqual(snapshot.ready.rows.map(row => [row.id, row.parentId, row.status]), [['a', null, 'ready'], ['b', null, 'completed'], ['child', 'b', null]]);
  assert.ok(Object.isFrozen(snapshot));assert.ok(Object.isFrozen(snapshot.inspector));
  assert.equal(JSON.stringify(snapshot).includes('privateNode'), false);assert.equal(JSON.stringify(snapshot).includes('copyText'), false);
  assert.deepEqual(f.fullRecords(), before);
});

test('actual capture pins canonical records rather than same-ID inspector projection objects', () => {
  const f = fixture(), source = f.env.captureDevModeUiSource({ kind: 'copy-code' }, ui);
  assert.notEqual(source.node, f.a);assert.equal(source.records.find(entry => entry.id === 'a').record, f.a);
  assert.equal(source.records.find(entry => entry.id === 'style').record, f.style);
  assert.equal(source.records.find(entry => entry.id === 'page').record, f.page);
  assert.equal(f.env.devModeUiSourceCurrent(source), true);
  f.nodeById.set('a', structuredClone(f.a));assert.equal(f.env.devModeUiSourceCurrent(source), false);
});

const sourceChanges = [
  ['same-ID canonical record replacement', f => f.nodeById.set('a', structuredClone(f.a))],
  ['canonical version', f => f.versions.set(f.a, 2)],
  ['whole unknown node field', f => f.a.privateNode.keep.push('changed')],
  ['ancestor/Page unknown field', f => f.page.privatePage.keep++],
  ['Page replacement', f => f.setPage({ ...f.page })],
  ['Page version', f => f.versions.set(f.page, 2)],
  ['ordered membership', f => f.env.pageNodeIds.get('page').reverse()],
  ['style replacement', f => f.nodeById.set('style', structuredClone(f.style))],
  ['style content', f => f.style.privateStyle = 'changed'],
  ['style version', f => f.versions.set(f.style, 2)],
  ['actor', f => f.env.viewerContext.me.id = 'other'],
  ['actor ABA epoch', f => f.actor(2)],
  ['document', f => f.env.viewerContext.documentId = 'other'],
  ['branch', f => f.env.branching.activeId = 'other'],
  ['permission', f => f.env.viewerContext.role = 'viewer'],
  ['readonly', f => f.env.viewerContext.readonly = true],
  ['selection ABA epoch', f => f.env.inspectorPositionEpoch++],
  ['cohort', f => f.state.selectedLayerTreeIds.push('b')],
  ['tool', f => f.state.activeTool = 'rectangle'],
  ['move tool', f => f.state.activeMoveTool = 'scale'],
  ['draft', f => f.state.draftObject = { id: 'draft', x: 1 }],
  ['page generation', f => f.env.pageSwitchSettleToken++],
  ['document revision', f => f.env.documentContentRevision++],
  ['variable revision', f => f.variables(2)],
  ['full history entry', f => f.env.localHistory.undo[0].unknown.keep = false],
  ['same-valued history entry replacement', f => f.env.localHistory.undo[0] = structuredClone(f.env.localHistory.undo[0])],
  ['history applying', f => f.env.localHistory.applying = true],
  ['history suppression', f => f.env.localHistory.suppressRecordDepth++],
  ['realtime applying', f => f.env.applyingRealtimeUpdate = true],
  ['history view', f => f.env.versionHistory.open = true],
  ['page settling', f => f.state.pageSwitchSettling = true],
  ['sidebar tab', f => f.state.sidebarTab = 'assets'],
  ['Dev tab', f => f.env.devTab = 'plugins'],
];
for (const [name, mutate] of sourceChanges) test(`actual native source denies ${name} before effect`, async () => {
  const f = fixture(), command = { kind: 'copy-code' }, token = f.capture(command), operation = f.operation();
  assert.ok(token);assert.equal(f.engine.current(token), true);mutate(f);
  assert.equal(f.engine.current(token), false);assert.equal(await f.engine.execute(token, command, operation.value), false);
  assert.deepEqual(f.writes, []);assert.deepEqual(f.downloads, []);assert.deepEqual(f.hints, []);
});

for (const kind of ['copy-code', 'copy-colors', 'copy-color', 'copy-property', 'copy-code-connect']) test(`actual ${kind} returns real native completion receipt without records/history writes`, async () => {
  const f = fixture({ readonly: true }), before = f.fullRecords(), command = { kind, ...(['copy-color', 'copy-property'].includes(kind) ? { index: 0 } : {}) };
  const expected = f.env.captureDevModeUiSource(command, ui).text, token = f.capture(command);
  assert.ok(token);assert.equal(await f.engine.execute(token, command, f.operation().value), true);
  assert.deepEqual(f.writes, [expected]);assert.equal(f.hints.length, 1);assert.deepEqual(f.fullRecords(), before);
});

test('native adapter rejects a true effect return without the installed private ACK receipt', async () => {
  const f = fixture(), command = { kind: 'copy-code' };
  const adapter = createDevModeNativeAdapter({ context: f.env.devModeContext, presentation: f.env.readDevModeSnapshot,
    captureSource: f.env.captureDevModeUiSource, sourceCurrent: f.env.devModeUiSourceCurrent,
    run: async () => true, acknowledge: port('createDevModeNativeAdapter', 'acknowledge', f.env) });
  const token = adapter.capture(command, ui, adapter.context());assert.ok(token);
  assert.equal(await adapter.execute(token, command, f.operation().value), false);assert.deepEqual(f.writes, []);
});

test('retired native clipboard completion cannot show hint, ACK or regain authority after same-ID ABA', async () => {
  const f = fixture(), pending = deferred(), command = { kind: 'copy-code' }, token = f.capture(command), op = f.operation();
  f.clipboard(pending);const run = f.engine.execute(token, command, op.value);
  assert.equal(f.writes.length, 1, 'OS write was already initiated; no cancellation claim');
  f.engine.release(token);f.state.selectedId = 'b';f.state.selectedId = 'a';pending.resolve();
  assert.equal(await run, false);assert.equal(f.engine.current(token), false);assert.deepEqual(f.hints, []);
  const fresh = f.capture(command);assert.ok(fresh);f.clipboard(null);
  assert.equal(await f.engine.execute(fresh, command, f.operation().value), true);assert.equal(f.hints.length, 1);
});

test('native clipboard rejection after canonical change has no legacy fallback or stale hint', async () => {
  const f = fixture(), pending = deferred(), command = { kind: 'copy-code' }, token = f.capture(command);
  f.clipboard(pending);const run = f.engine.execute(token, command, f.operation().value);
  f.a.width++;pending.reject(new Error('denied'));assert.equal(await run, false);assert.deepEqual(f.hints, []);
});

test('retired native clipboard completion cannot clear a newer actual held writer or its ACK', async () => {
  const f = fixture(), first = deferred(), second = deferred(), command = { kind: 'copy-code' };
  const old = f.capture(command);assert.ok(old);f.clipboard(first);
  const oldRun = f.engine.execute(old, command, f.operation().value);f.engine.release(old);
  const next = f.capture(command);assert.ok(next);f.clipboard(second);
  const nextRun = f.engine.execute(next, command, f.operation().value), held = f.env.devModeUiWrite;
  assert.ok(held);first.resolve();assert.equal(await oldRun, false);
  assert.equal(f.env.devModeUiWrite, held);assert.equal(f.engine.current(next), true);assert.deepEqual(f.hints, []);
  second.resolve();assert.equal(await nextRun, true);assert.equal(f.env.devModeUiWrite, null);assert.equal(f.hints.length, 1);
});

for (const id of ['figma-to-code', 'variables-to-css', 'design-lint', 'anima']) test(`actual ${id} generator publishes a private current result and exact copy payload`, async () => {
  const f = fixture({ readonly: true }), before = f.fullRecords(), command = { kind: 'run-plugin', id }, token = f.capture(command);
  assert.ok(token);assert.equal(await f.engine.execute(token, command, f.operation().value), true);
  const expected = calculateDevModePluginResult(id, f.env.activeDevModeInspectorNode(), ui, 0);
  assert.deepEqual(f.env.devModePrivatePluginResult, expected);
  assert.deepEqual(f.engine.read(ui).inspector.pluginResult, { title: expected.title, lines: expected.lines, canCopy: !!expected.copyText });
  const copy = { kind: 'copy-plugin-result' }, copyToken = f.capture(copy);assert.ok(copyToken);
  assert.equal(await f.engine.execute(copyToken, copy, f.operation().value), true);assert.deepEqual(f.writes, [expected.copyText]);
  assert.deepEqual(f.fullRecords(), before);assert.equal(JSON.stringify(f.engine.read(ui)).includes('copyText'), false);
});

test('actual plugin result survives its own tab switch but is hidden after actor/selection retirement', async () => {
  const f = fixture(), command = { kind: 'run-plugin', id: 'figma-to-code' }, token = f.capture(command);
  assert.equal(await f.engine.execute(token, command, f.operation().value), true);
  f.env.devTab = 'plugins';assert.ok(f.engine.read(ui).inspector.pluginResult);
  f.env.inspectorPositionEpoch++;assert.equal(f.engine.read(ui).inspector.pluginResult, null);
  f.state.selectedId = 'b';f.state.selectedId = 'a';assert.equal(f.engine.read(ui).inspector.pluginResult, null);
});

test('actual InspectorFrame devTab transition preserves current native plugin result through cancellation and copy', async () => {
  const f = fixture(), frame = attachInspectorFrame(f), before = f.fullRecords();
  const command = { kind: 'run-plugin', id: 'figma-to-code' }, token = f.capture(command);
  assert.ok(token);assert.equal(await f.engine.execute(token, command, f.operation().value), true);
  const expected = f.engine.read(ui).inspector.pluginResult, copyText = f.env.devModePrivatePluginResult.copyText, epoch = f.env.inspectorPositionEpoch,
    originalSource = f.env.devModePrivatePluginSource;
  assert.ok(expected);
  assert.equal(f.env.inspectorFrameUi.changeUi({ devTab: 'plugins' }), true);
  assert.equal(frame.store.getState().readUi().devTab, 'plugins');assert.equal(f.env.inspectorPositionEpoch, epoch + 1, 'actual outgoing Position cancellation ran');
  assert.ok(frame.calls.includes('inspector'), 'actual installed routeChanged rendered the Inspector');
  assert.deepEqual(f.engine.read(ui).inspector.pluginResult, expected, 'same canonical selection must retain its exact result through owned tab switch');
  assert.notEqual(f.env.devModePrivatePluginSource, originalSource, 'result alone receives a private successor');
  assert.equal(originalSource.selectionEpoch, epoch);assert.equal(originalSource.devTab, 'inspect');
  assert.equal(f.engine.current(token), false, 'old native command source is never renewed');
  const copy = { kind: 'copy-plugin-result' }, copyToken = f.capture(copy);assert.ok(copyToken);
  assert.equal(await f.engine.execute(copyToken, copy, f.operation().value), true);assert.deepEqual(f.writes, [copyText]);
  assert.equal(f.env.inspectorFrameUi.changeUi({ devTab: 'inspect' }), true);assert.deepEqual(f.engine.read(ui).inspector.pluginResult, expected);
  assert.deepEqual(f.fullRecords(), before);
});

const routeCancellationChanges = [
  ['canonical selection', f => { f.state.selectedId = 'b';f.state.selectedLayerTreeId = 'b';f.state.selectedLayerTreeIds = ['b']; }],
  ['actor epoch', f => f.actor(2)],
  ['actor ID', f => f.env.viewerContext.me.id = 'other'],
  ['canonical record replacement', f => f.nodeById.set('a', structuredClone(f.a))],
  ['whole record contents', f => f.a.privateNode.keep.push('foreign')],
  ['history receipt', f => f.env.localHistory.undo[0] = structuredClone(f.env.localHistory.undo[0])],
  ['tool', f => f.state.activeTool = 'rectangle'],
  ['draft', f => f.state.draftObject = { id: 'foreign-draft' }],
  ['extra cancellation epoch', f => f.env.inspectorPositionEpoch++],
];
for (const [name, mutate] of routeCancellationChanges) test(`actual Frame cancellation cannot carry private plugin result through foreign ${name}`, async () => {
  const f = fixture(), frame = attachInspectorFrame(f), command = { kind: 'run-plugin', id: 'figma-to-code' }, token = f.capture(command);
  assert.ok(token);assert.equal(await f.engine.execute(token, command, f.operation().value), true);
  const originalSource = f.env.devModePrivatePluginSource;let cancelled = false;
  f.env.inspectorPositionUi = { cancelInteractions() { cancelled = true;mutate(f); } };
  frame.store.getState().changeUi({ devTab: 'plugins' });
  assert.equal(cancelled, true);assert.equal(f.env.devModePrivatePluginSource, originalSource);
  assert.equal(f.engine.read(ui).inspector.pluginResult, null);assert.equal(f.engine.current(token), false);
  assert.equal(f.capture({ kind: 'copy-plugin-result' }), null);
});

test('actual rejected Frame routeSequence transition cannot adopt its prepared plugin successor', async () => {
  const f = fixture(), frame = attachInspectorFrame(f), command = { kind: 'run-plugin', id: 'figma-to-code' }, token = f.capture(command);
  assert.ok(token);assert.equal(await f.engine.execute(token, command, f.operation().value), true);
  const originalSource = f.env.devModePrivatePluginSource, epoch = f.env.inspectorPositionEpoch;let nested = null;
  f.env.inspectorPositionUi = { cancelInteractions() { nested = frame.store.getState().changeUi({ devTab: 'plugins' }); } };
  assert.equal(frame.store.getState().changeUi({ devTab: 'plugins' }), false);assert.equal(nested, false);
  assert.equal(frame.store.getState().readUi().devTab, 'inspect');assert.equal(f.env.inspectorPositionEpoch, epoch + 1);
  assert.equal(f.env.devModePrivatePluginSource, originalSource);assert.equal(f.engine.read(ui).inspector.pluginResult, null);
  assert.equal(f.engine.current(token), false);assert.deepEqual(frame.calls, []);
});

test('actual writing-owner veto preserves old current result without fabricating a tab successor', async () => {
  const f = fixture(), frame = attachInspectorFrame(f), command = { kind: 'run-plugin', id: 'figma-to-code' }, token = f.capture(command);
  assert.ok(token);assert.equal(await f.engine.execute(token, command, f.operation().value), true);
  const originalSource = f.env.devModePrivatePluginSource, result = f.engine.read(ui).inspector.pluginResult, epoch = f.env.inspectorPositionEpoch;
  f.env.inspectorPositionWriting = 1;
  assert.equal(frame.store.getState().changeUi({ devTab: 'plugins' }), false);
  assert.equal(frame.store.getState().readUi().devTab, 'inspect');assert.equal(f.env.inspectorPositionEpoch, epoch);
  assert.equal(f.env.devModePrivatePluginSource, originalSource);assert.deepEqual(f.engine.read(ui).inspector.pluginResult, result);
  assert.deepEqual(f.cancellationRequests, ['position']);assert.equal(f.env.devModePluginRouteTransfer, null);
});

test('silent native devTab ingress does not infer an accepted result transfer or revive it later', async () => {
  const f = fixture(), frame = attachInspectorFrame(f), command = { kind: 'run-plugin', id: 'figma-to-code' }, token = f.capture(command);
  assert.ok(token);assert.equal(await f.engine.execute(token, command, f.operation().value), true);
  const originalSource = f.env.devModePrivatePluginSource;
  assert.equal(frame.store.getState().changeUi({ devTab: 'plugins' }, { notify: false }), true);
  assert.equal(f.env.devModePrivatePluginSource, originalSource);assert.equal(f.engine.read(ui).inspector.pluginResult, null);assert.equal(f.engine.current(token), false);
  assert.equal(frame.store.getState().changeUi({ devTab: 'inspect' }), true);
  assert.equal(f.env.devModePluginRouteTransfer, null);assert.equal(f.env.devModePrivatePluginSource, originalSource);
  assert.equal(f.engine.read(ui).inspector.pluginResult, null);
});

test('actual plugin own publication cannot emit a stale finished hint after a synchronous foreign actor transition', async () => {
  const f = fixture(), command = { kind: 'run-plugin', id: 'figma-to-code' }, token = f.capture(command);
  assert.ok(token);let published = false;
  f.env.window.FigmigEditorUI.publishDevMode = () => { published = true;f.actor(2); };
  assert.equal(await f.engine.execute(token, command, f.operation().value), false);
  assert.equal(published, true);assert.equal(f.engine.read(ui).inspector.pluginResult, null);assert.deepEqual(f.hints, []);
});

for (const [name, command, expected] of [
  ['plain', { kind: 'ready-select', id: 'b', additive: false, range: false }, ['b']],
  ['range', { kind: 'ready-select', id: 'b', additive: false, range: true }, ['a', 'b']],
  ['toggle-add', { kind: 'ready-select', id: 'b', additive: true, range: false }, ['a', 'b']],
]) test(`actual Ready ${name} accepts only shipped controller ACK and preserves full records/history`, async () => {
  const f = fixture({ readonly: true }), before = f.fullRecords(), token = f.capture(command);
  assert.ok(token);assert.equal(await f.engine.execute(token, command, f.operation().value), true);
  assert.deepEqual(f.state.selectedLayerTreeIds, expected);assert.equal(f.state.selectedId, 'b');
  assert.equal(f.commits.length, 1);assert.equal(f.env.devModeSelectionReceipts.has(f.commits[0]), true);
  assert.equal(f.engine.current(token), true);assert.deepEqual(f.fullRecords(), before);
});

test('actual Ready toggle-remove ACK selects surviving canonical primary/cohort', async () => {
  const f = fixture();f.env.selectionController.commit({ targetKind: 'doc', selectedId: 'b', selectedLayerTreeId: 'b', selectedLayerTreeIds: ['a', 'b'] });
  f.commits.length = 0;const command = { kind: 'ready-select', id: 'b', additive: true, range: false }, token = f.capture(command);
  assert.ok(token);assert.equal(await f.engine.execute(token, command, f.operation().value), true);
  assert.deepEqual(f.state.selectedLayerTreeIds, ['a']);assert.equal(f.state.selectedId, 'a');assert.equal(f.commits.length, 1);
});

test('actual Ready fallback focus uses requireAcknowledgedCommit and accepts its owned selection', async () => {
  const f = fixture({ sidebarTab: 'assets' }), command = { kind: 'ready-select', id: 'b', additive: false, range: false }, token = f.capture(command);
  assert.equal(await f.engine.execute(token, command, f.operation().value), true);assert.equal(f.state.selectedId, 'b');
  assert.equal(f.commits.length, 1);assert.equal(f.env.devModeSelectionReceipts.has(f.commits[0]), true);
});

for (const sidebarTab of ['layers', 'assets']) test(`actual Ready ${sidebarTab} refuses cancelled canonical controller commit`, async () => {
  const f = fixture({ sidebarTab }), command = { kind: 'ready-select', id: 'b', additive: false, range: false }, token = f.capture(command);
  assert.ok(token);assert.equal(f.engine.current(token), true);
  f.env.inspectorPositionWriting = 1;
  assert.equal(await f.engine.execute(token, command, f.operation().value), false);
  assert.equal(f.state.selectedId, 'a');assert.equal(f.commits.length, 0);assert.deepEqual(f.menus, []);
  assert.deepEqual(f.cancellationRequests, ['position'], 'actual beforeCommit reached the writing owner');
});

for (const sidebarTab of ['layers', 'assets']) test(`actual Ready ${sidebarTab} context menu refuses cancelled selection before any menu opens`, async () => {
  const f = fixture({ sidebarTab }), command = { kind: 'ready-context-menu', id: 'b', x: 11, y: 12 }, token = f.capture(command);
  assert.ok(token);assert.equal(f.engine.current(token), true);f.env.inspectorPositionWriting = 1;
  assert.equal(await f.engine.execute(token, command, f.operation().value), false);
  assert.deepEqual(f.cancellationRequests, ['position']);assert.equal(f.commits.length, 0);assert.deepEqual(f.menus, []);assert.equal(f.state.selectedId, 'a');
});

for (const range of [false, true]) test(`actual Ready ${range ? 'range' : 'plain'} accepts a proven identical requested no-op without fabricating an ACK`, async () => {
  const f = fixture();
  Object.assign(f.state, { selectedId: 'b', selectedLayerTreeId: 'b', selectedLayerTreeIds: range ? ['a', 'b'] : ['b'],
    layerSelectionAnchorId: range ? 'a' : 'b', layerKeyboardNavigationActive: true,
    pendingScrollNodeId: 'b', pendingCenterNodeId: null, hoveredId: null, activeCommentId: null });
  const before = f.fullRecords(), command = { kind: 'ready-select', id: 'b', additive: false, range }, token = f.capture(command);
  assert.ok(token);assert.equal(await f.engine.execute(token, command, f.operation().value), true);
  assert.equal(f.commits.length, 0);assert.deepEqual(f.fullRecords(), before);
});

const ownChanges = [
  ['tool', f => f.state.activeTool = 'rectangle'], ['move tool', f => f.state.activeMoveTool = 'scale'],
  ['draft object', f => f.state.draftObject = { id: 'new-draft' }], ['post-ACK epoch', f => f.env.inspectorPositionEpoch++],
  ['post-ACK actor', f => f.actor(2)], ['post-ACK readonly', f => f.env.viewerContext.readonly = true],
  ['foreign controller commit', f => f.env.selectionController.commit({ targetKind: 'doc', selectedId: 'child' })],
  ['target record replacement', f => f.nodeById.set('b', structuredClone(f.b))],
];
for (const [name, mutate] of ownChanges) test(`actual owned Ready ACK cannot cover foreign ${name}`, async () => {
  const f = fixture(), command = { kind: 'ready-select', id: 'b', additive: false, range: false }, token = f.capture(command);
  assert.ok(token);assert.equal(f.engine.current(token), true);let visited = false;
  f.afterSurface(() => { f.afterSurface(null);visited = true;mutate(f); });
  assert.equal(await f.engine.execute(token, command, f.operation().value), false);assert.equal(f.engine.current(token), false);
  assert.equal(visited, true, 'actual native selection publication reached the foreign transition');assert.ok(f.commits.length >= 1);
});

test('actual owned Ready document-vector exit is accepted only for its native changed primary', async () => {
  const f = fixture();f.state.vectorEditNodeId = 'a';
  const command = { kind: 'ready-select', id: 'b', additive: false, range: false }, token = f.capture(command);
  assert.equal(await f.engine.execute(token, command, f.operation().value), true);assert.equal(f.state.vectorEditNodeId, null);
});

test('actual Ready context menu consumes a real own selection and exact native menu call', async () => {
  const f = fixture(), before = f.fullRecords(), command = { kind: 'ready-context-menu', id: 'b', x: 213.25, y: 91.5 }, token = f.capture(command);
  assert.equal(await f.engine.execute(token, command, f.operation().value), true);
  assert.deepEqual(f.menus, [{ x: 213.25, y: 91.5, items: [{ id: 'b', action: 'inspect' }], options: { returnFocusTarget: 'canvas-application', nativeRoot: { kind: 'layer', id: 'b' } } }]);
  assert.equal(f.state.selectedId, 'b');assert.equal(f.commits.length, 1);assert.deepEqual(f.fullRecords(), before);
});

test('actual Ready context menu denies before opening after foreign own-publication transition', async () => {
  const f = fixture(), command = { kind: 'ready-context-menu', id: 'b', x: 11, y: 12 }, token = f.capture(command);
  f.afterSurface(() => { f.state.activeTool = 'rectangle'; });
  assert.equal(await f.engine.execute(token, command, f.operation().value), false);assert.deepEqual(f.menus, []);
});

test('actual native local source is canonical, whole-record versioned and readable under readonly', async () => {
  const f = fixture({ readonly: true });f.env.selectionController.commit({ targetKind: 'local', activeLocalObjectId: f.local.id });
  const command = { kind: 'copy-code' }, token = f.capture(command);assert.ok(token);
  assert.equal(await f.engine.execute(token, command, f.operation().value), true);
  const second = f.capture(command);f.locals.set(f.local.id, structuredClone(f.local));
  assert.equal(f.engine.current(second), false);assert.equal(await f.engine.execute(second, command, f.operation().value), false);
});

for (const retired of [false, true]) test(`actual readonly asset download ${retired ? 'drops late raster' : 'completes with native ACK'} without native record/history writes`, async () => {
  const f = fixture({ readonly: true }), pending = deferred(), before = f.fullRecords(), command = { kind: 'download-asset', index: 0 };
  const token = f.capture(command);assert.ok(token);f.raster(pending);
  const run = f.engine.execute(token, command, f.operation().value);
  if (retired) f.a.privateNode.keep.push('late');
  pending.resolve(new Blob(['captured raster bytes'], { type: 'image/png' }));
  assert.equal(await run, !retired);assert.equal(f.downloads.length, retired ? 0 : 1);
  if (!retired) { assert.equal(await f.downloads[0].blob.text(), 'captured raster bytes');assert.equal(f.downloads[0].filename, 'Alpha.png');assert.deepEqual(f.fullRecords(), before); }
  else assert.deepEqual(f.hints, []);
});

test('actual late immutable handoff version cannot update cache, server history or clipboard after release', async () => {
  const f = fixture(), pending = deferred(), command = { kind: 'copy-link' }, token = f.capture(command);
  f.env.window.FigmaViewerApi = { apiFetch() {} };f.env.createNamedServerVersion = () => pending.promise;
  f.env.normalizeServerVersionRecord = value => value;
  const run = f.engine.execute(token, command, f.operation().value);
  f.engine.release(token);pending.resolve({ id: 'version-1', serverSnapshotSeq: 3 });
  assert.equal(await run, false);assert.equal(f.env.devModeHandoffVersionIds.size, 0);assert.deepEqual(f.env.versionHistory.serverRecords, []);
  assert.deepEqual(f.writes, []);assert.deepEqual(f.hints, []);
});

test('actual local handoff link copies current native layer/revision URL without a server or history write', async () => {
  const f = fixture({ readonly: true }), before = f.fullRecords(), command = { kind: 'copy-link' }, token = f.capture(command);
  assert.equal(await f.engine.execute(token, command, f.operation().value), true);
  const href = new URL(f.writes[0]);assert.equal(href.searchParams.get('handoff-revision'), '1');
  assert.equal(new URLSearchParams(href.hash.slice(1)).get('selection'), 'a');assert.deepEqual(f.fullRecords(), before);
});

test('actual native adapter rejects wrong command, invalid index, cross-adapter and aborted operation before effects', async () => {
  const f = fixture(), command = { kind: 'copy-code' }, token = f.capture(command), aborted = f.operation();aborted.abort.abort();
  assert.equal(await f.engine.execute(token, { kind: 'copy-colors' }, f.operation().value), false);
  assert.equal(f.capture({ kind: 'copy-color', index: -1 }), null);assert.equal(f.capture({ kind: 'copy-color', index: 9000 }), null);
  assert.equal(await fixture().engine.execute(token, command, f.operation().value), false);
  assert.equal(await f.engine.execute(token, command, aborted.value), false);assert.deepEqual(f.writes, []);
});
