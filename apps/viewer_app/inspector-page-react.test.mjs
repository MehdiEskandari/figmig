import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createInspectorPageReactAdapter } from './viewer-app/inspector-page-react-adapter.js';
import { createInspectorSessionCoordinator } from './viewer-app/inspector-session-coordinator.js';
import { viewerFunctionSource } from './viewer-app/viewer-function-test-support.mjs';
import * as utils from './core/utils.js';
import { buildPageStyleCatalogTree, pageStyleCatalogFolderKey, textStyleCatalogMetric } from './viewer-app/page-style-catalog-utils.js';

const source = readFileSync(new URL('./viewer-app.js', import.meta.url), 'utf8');
const { outputFiles } = await build({ stdin: { contents: `export * from './src/features/inspector-page/store';`,
  resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createInspectorPageStore } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

/** Execute the actual installed factory and session participant. The explicit
 * history/realtime/persistence ports observe native dispatch ordering; actual
 * native Undo/Redo and browser reload remain mounted fixture gates. */
function fixture() {
  const page = { id: 'page-a', name: 'Page A', backgroundColor: '#EEEEEE', backgroundVisible: true,
    variableModeBySet: [{ setId: 'other', modeId: 'retained' }], privateMetadata: { preserved: [1, 2] } };
  const other = { id: 'page-b', name: 'Page B', backgroundVisible: false, variableModeBySet: [] };
  const collection = { id: 'colors', name: 'Colors', defaultModeId: 'light',
    modes: [{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }] };
  const errors = [], events = [], scope = { editable: true, actorEpoch: 0, selected: false };
  const store = createInspectorPageStore(error => errors.push(error));
  const identities = new WeakMap();let identity = 0;
  const env = { createInspectorPageReactAdapter, utils, state: { pageId: page.id, selectedId: '', selectedLayerTreeIds: [],
    activeLocalObjectId: '', activeToolbarMode: 'design', activeTool: 'move', activeColorEditor: null },
    nativeInspectorPage: null, nativePagePaintEditor: null, inspectorPageReady: true, inspectorPageAttached: true, inspectorPageEpoch: 0,
    inspectorPageWriting: 0, inspectorPageCancelPending: false, inspectorPageCancelQueued: false, inspectorAppearanceEpoch: 0,
    prototypePlayerSurface: false, pageSwitchSettleToken: 0, versionHistory: { open: false },
    viewerContext: { documentId: 'doc', me: { id: 'actor' } },
    data: { pages: [page, other] }, pageById: new Map([[page.id, page], [other.id, other]]),
    variableDefinitionRevision: 0, variableCollections: [collection],
    catalogStyles: [{ id: 'text-a', styleType: 'TEXT', name: 'Type/Body', fontSize: 14, lineHeight: 20, lineHeightUnit: 'PIXELS' },
      { id: 'fill-a', styleType: 'FILL', name: 'Brand/Primary', fills: [{ color: '#226688' }] }],
    buildPageStyleCatalogTree, pageStyleCatalogFolderKey, textStyleCatalogMetric,
    documentStyleRows: kind => env.catalogStyles.filter(style => style.styleType === kind),
    paintDisplayColor: paint => paint?.color || '#ff5c87',
    el: { inspectorBody: { contains: anchor => anchor?.fixtureOwner === true } },
    agentsUi: { openSetup: anchor => events.push(['agents-setup', anchor]) },
    openTextStyleEditor: (style, anchor, options) => { events.push(['style-editor', style, anchor, options]);return true; },
    applyDocumentStyleToSelection: (id, options) => { events.push(['style-apply', id, options]);return true; },
    createDocumentStyleFromSelection: (kind, collection) => { events.push(['style-create', kind, collection]);return null; },
    localHistory: { undo: [], redo: ['existing-redo'], applying: false, suppressRecordDepth: 0 }, CONST: { LOCAL_HISTORY_LIMIT: 5 },
    fileHeaderContextKey: () => 'document', inspectorUiValue: () => ({ tab: 'design' }),
    designPencilToolPanelIsActive: () => false, designFramePresetToolPanelIsActive: () => false,
    selectedInspectorSelectionModel: () => ({ entries: scope.selected ? [{}] : [] }), viewerSessionAllowsMutation: () => scope.editable,
    currentPage: () => env.pageById.get(env.state.pageId),
    contextMenuIdentity(record) { if (!identities.has(record)) identities.set(record, ++identity);return identities.get(record); },
    paintAuxiliaryRecordVersion: record => env.contextMenuIdentity(record),
    currentPageStoredBackgroundColor: record => record?.backgroundColor || '#EEEEEE',
    pageVariableModeCollections: () => env.variableCollections,
    pageVariableModeEntries: record => record.variableModeBySet.filter(entry => entry.setId === 'colors').map(entry => ({
      setId: entry.setId, collection, label: entry.modeId === 'DEFAULT' ? 'Auto (Light)' : entry.modeId === 'dark' ? 'Dark' : 'Light' })),
    rgbaParts: () => ({ r: 238, g: 238, b: 238, a: 1 }), colorHexToken: value => value.replace('#', ''),
    FIGMA_LEGACY_PAGE_BACKGROUND: '#EEEEEE',
    createLocalHistorySnapshot(label) { events.push(['history-capture', label]);f.beforeHistory?.();return { label, pages: structuredClone(env.data.pages) }; },
    mirrorPageMutationToRealtime(id) { events.push(['realtime', id, env.nativeInspectorPage.isCurrent(store.getState().token), env.localHistory.undo.length]);f.onPublish?.(); },
    persistLocalScene() { events.push(['persist']); }, renderSidebarPanel() { events.push(['sidebar']); },
    renderInspector() { events.push(['inspector']);store.getState().publish(); },
    refreshAfterNodeMutation(options) { events.push(['canvas-refresh', options]); }, renderCanvas(_force, options) { events.push(['canvas', options]); },
    flashToolHint(text) { events.push(['hint', text]); },
    closeActiveColorEditor() { env.state.activeColorEditor = null; }, closeActiveDesignFlyouts() { env.state.activeColorEditor = null; },
    setActiveColorEditor(collection) { env.state.activeColorEditor = { collection }; }, queueMicrotask,
    window: { FigmaViewerComments: { service: { getScopeEpoch: () => scope.actorEpoch } },
      FigmigEditorUI: { connectInspectorPage(engine) { store.getState().connect(engine); },
        publishInspectorPage() { store.getState().publish(); }, cancelInspectorPageInteractions() { store.getState().cancelInteractions(); } } },
  };
  env.nodeById = new Map(env.catalogStyles.map(record => [record.id, record]));
  for (const name of ['getInspectorPageContext', 'publishInspectorPage', 'withInspectorPageWrite', 'cancelInspectorPageBeforeTransition', 'readPageStyleCatalogSource', 'createNativeInspectorPage']) {
    env[name] = Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(env);
  }
  const sessions = createInspectorSessionCoordinator();
  sessions.register('page', { interactionId: () => env.nativeInspectorPage?.interaction(), writing: () => env.inspectorPageWriting > 0,
    requestCancel: () => { env.inspectorPageCancelPending = true; }, cancel: env.cancelInspectorPageBeforeTransition });
  env.prepareInspectorSessionMutation = metadata => sessions.beforeMutation(metadata);
  const f = { env, page, other, collection, store, scope, errors, events, sessions,
    connect() { env.createNativeInspectorPage();return store.getState().token; } };
  return f;
}

test('actual Page factory acknowledges its canonical successor before realtime, history UI and persistence publication', () => {
  const h = fixture(), token = h.connect();
  const before = structuredClone(h.env.data.pages);
  assert.equal(h.store.getState().command(token, { kind: 'mode', collectionId: 'colors', modeId: 'dark' }), true);
  assert.deepEqual(h.env.localHistory.undo[0].pages, before);
  assert.deepEqual(h.env.data.pages[0], { ...before[0], variableModeBySet: [...before[0].variableModeBySet, { setId: 'colors', modeId: 'dark' }] });
  assert.equal(h.env.data.pages[1], h.other);assert.equal(h.store.getState().token, token);
  assert.deepEqual(h.events.find(event => event[0] === 'realtime'), ['realtime', 'page-a', true, 1]);
  assert.equal(h.env.localHistory.redo.length, 0);assert.deepEqual(h.errors, []);
  assert.notEqual(h.store.getState().snapshot.collections[0], h.collection);
});

test('Page catalog UI intent is scoped presentation and allocates no canonical Page or native history records', () => {
  const h = fixture(), token = h.connect(), snapshot = h.store.getState().snapshot;
  assert.equal(h.store.getState().toggleStyleFolder(token, 'text:type'), true);
  assert.equal(h.store.getState().selectTextStyle(token, 'text-a'), true);
  assert.equal(h.store.getState().dismissAgents(token), true);
  assert.equal(h.store.getState().selectTextStyle(token, 'fill-a'), false);
  assert.equal(h.store.getState().toggleStyleFolder(token, 'unknown'), false);
  assert.deepEqual(h.env.localHistory.undo, []);assert.equal(h.env.data.pages[0], h.page);
  const row = snapshot.styleGroups[0].rows.find(row => row.id === 'text-a');
  assert.equal(row.meta, '14/20');assert.equal('style' in row, false);assert.equal('record' in row, false);
  h.env.state.pageId = 'page-b';h.store.getState().publish();
  assert.deepEqual(h.store.getState().expandedStyleFolders, ['text:type']);assert.equal(h.store.getState().selectedTextStyle, 'text-a');
  assert.equal(h.store.getState().agentsDismissed, true);
  h.env.viewerContext.me.id = 'other-actor';h.store.getState().publish();
  assert.deepEqual(h.store.getState().expandedStyleFolders, []);assert.equal(h.store.getState().selectedTextStyle, '');
  assert.equal(h.store.getState().agentsDismissed, false);assert.deepEqual(h.errors, []);
});

test('the actual captured Page catalog dispatches only reachable native style/setup destinations', () => {
  const h = fixture(), token = h.connect(), anchor = { isConnected: true, fixtureOwner: true };
  assert.equal(h.store.getState().command(token, { kind: 'style-edit', styleId: 'text-a' }, anchor), true);
  assert.deepEqual(h.events.find(event => event[0] === 'style-editor'), ['style-editor', h.env.catalogStyles[0], anchor, { source: 'page-style-catalog' }]);
  assert.equal(h.store.getState().command(token, { kind: 'style-create', styleKind: 'color' }), true);
  assert.deepEqual(h.events.find(event => event[0] === 'style-create'), ['style-create', 'FILL', 'fills']);
  assert.equal(h.store.getState().command(token, { kind: 'agents-setup' }, anchor), true);
  for (const command of [{ kind: 'style-edit', styleId: 'fill-a' }, { kind: 'style-edit', styleId: 'unknown' },
    { kind: 'style-create', styleKind: 'unknown' }]) assert.equal(h.store.getState().command(token, command, anchor), false);
  assert.equal(h.store.getState().command(token, { kind: 'style-edit', styleId: 'text-a' }, { isConnected: false }), false);
  assert.deepEqual(h.env.localHistory.undo, []);assert.deepEqual(h.errors, []);
});

test('catalog same-ID replacement, in-place definition changes, removed resources and lost permission retire style intents', () => {
  for (const mutate of [h => { h.env.catalogStyles[0] = { ...h.env.catalogStyles[0] };h.env.nodeById.set('text-a', h.env.catalogStyles[0]); },
    h => { h.env.catalogStyles[0].fontSize = 18; }, h => { h.env.catalogStyles.splice(0, 1);h.env.nodeById.delete('text-a'); },
    h => { h.scope.editable = false; }, h => { h.scope.selected = true; }]) {
    const h = fixture(), token = h.connect();mutate(h);
    assert.equal(h.store.getState().command(token, { kind: 'style-edit', styleId: 'text-a' }, { isConnected: true, fixtureOwner: true }), false);
    assert.equal(h.events.some(event => event[0] === 'style-editor'), false);assert.deepEqual(h.env.localHistory.undo, []);
    assert.deepEqual(h.errors, []);
  }
});

test('same-mode activation is unchanged; DEFAULT stays explicit and INHERIT removes only its collection', () => {
  const h = fixture(), token = h.connect(), command = modeId => ({ kind: 'mode', collectionId: 'colors', modeId });
  assert.equal(h.store.getState().command(token, command('DEFAULT')), true);
  assert.equal(h.store.getState().command(token, command('DEFAULT')), true);assert.equal(h.env.localHistory.undo.length, 1);
  assert.equal(h.store.getState().command(token, command('INHERIT')), true);
  assert.deepEqual(h.env.data.pages[0].variableModeBySet, h.page.variableModeBySet);
  assert.equal(h.env.localHistory.undo.length, 2);
});

test('actual visibility mutation retains every unrelated Page field and the other Page', () => {
  const h = fixture(), token = h.connect();
  assert.equal(h.store.getState().command(token, { kind: 'visibility' }), true);
  assert.deepEqual(h.env.data.pages[0], { ...h.page, backgroundVisible: false });
  assert.equal(h.env.data.pages[1], h.other);
});

test('native Page auxiliary fast updates publish the current React row without rendering the Inspector', () => {
  const h = fixture();h.connect();
  Object.assign(h.env, {
    clonePaint: structuredClone, pageBackgroundMutationHistorySnapshot: null,
    pageBackgroundSyntheticPaint: record => ({ type: 'SOLID', color: record.backgroundColor, opacity: 1, visible: true }),
    rgbaParts: () => ({ r: 51, g: 102, b: 170, a: 1 }),
    rgbaFromParts: ({ r, g, b, a }) => `rgba(${r},${g},${b},${a})`, colorHexToken: () => '3366AA',
    patchPaintAuxiliaryRecord: (record, patch) => Object.assign(record, patch),
    pushPageBackgroundHistorySnapshot: pageId => ({ pageId }),
    syncCanvasColorVariable: () => h.events.push(['canvas-color']),
  });
  h.env.colorPickerCollectionIsSupported = Function('env', `with(env){return (${viewerFunctionSource(source, 'colorPickerCollectionIsSupported')});}`)(h.env);
  const update = Function('env', `with(env){return (${viewerFunctionSource(source, 'updatePaintCollection')});}`)(h.env);
  update('pageBackground', 0, paint => ({ ...paint, color: '#3366AA', opacity: .8 }), { skipFlyoutRender: true });
  assert.equal(h.store.getState().snapshot.hex, '3366AA');assert.equal(h.store.getState().snapshot.backgroundOpen, false);
  assert.equal(h.env.currentPage().backgroundColor, 'rgba(51,102,170,0.8)');
  assert.equal(h.events.some(event => event[0] === 'inspector'), false);assert.deepEqual(h.errors, []);
});

test('unknown collection/mode, lost permissions, page replacement and retired same-ID sources cannot write or allocate history', () => {
  for (const change of [h => { h.scope.editable = false; }, h => { h.scope.actorEpoch++; }, h => { h.env.state.pageId = 'page-b'; },
    h => { h.env.data.pages[0] = { ...h.page };h.env.pageById.set('page-a', h.env.data.pages[0]); },
    h => { h.env.variableDefinitionRevision++; }, h => { h.scope.selected = true; }]) {
    const h = fixture(), token = h.connect();change(h);
    assert.equal(h.store.getState().command(token, { kind: 'visibility' }), false);
    assert.equal(h.env.localHistory.undo.length, 0);assert.deepEqual(h.env.localHistory.redo, ['existing-redo']);
    assert.deepEqual(h.errors, []);
  }
  const h = fixture(), token = h.connect();
  for (const command of [{ kind: 'mode', collectionId: 'unknown', modeId: 'dark' }, { kind: 'mode', collectionId: 'colors', modeId: 'unknown' }]) {
    assert.equal(h.store.getState().command(token, command), false);
  }
  assert.equal(h.env.localHistory.undo.length, 0);
});

test('reentrant native publication cannot interleave a foreign write or replace its acknowledged history', async () => {
  const h = fixture(), token = h.connect();let foreign;
  h.onPublish = () => { foreign = h.sessions.beforeMutation({ interactionId: 'foreign' }); };
  assert.equal(h.store.getState().command(token, { kind: 'visibility' }), true);
  assert.equal(foreign, false);assert.equal(h.env.localHistory.undo.length, 1);
  await Promise.resolve();assert.equal(h.env.inspectorPageWriting, 0);assert.equal(h.env.inspectorPageCancelPending, false);
  assert.equal(h.env.nativeInspectorPage.isCurrent(token), false);assert.deepEqual(h.errors, []);
});

test('source retirement and Page-array reorder during history capture fail before the first canonical install', () => {
  for (const before of [h => h.store.getState().disconnect(), h => h.env.data.pages.reverse()]) {
    const h = fixture(), token = h.connect();h.beforeHistory = () => before(h);
    assert.equal(h.store.getState().command(token, { kind: 'visibility' }), false);
    assert.equal(h.env.pageById.get('page-a'), h.page);assert.equal(h.env.pageById.get('page-b'), h.other);
    assert.equal(h.env.localHistory.undo.length, 0);assert.deepEqual(h.env.localHistory.redo, ['existing-redo']);
  }
});

test('hidden Page publication cannot cancel the active selected-layer owner', () => {
  const h = fixture();h.env.inspectorPageAttached = false;let cancellations = 0;
  h.sessions.register('selected-layer', { interactionId: () => 'layer-preview', writing: () => false, requestCancel() {}, cancel() { cancellations++; } });
  h.connect();h.store.getState().publish();assert.equal(cancellations, 0);assert.equal(h.store.getState().token, null);
});

test('a connection installed reentrantly during projection publishes the replacement, never the retired Page', () => {
  const h = fixture(), second = fixture();second.page.backgroundColor = '#224466';second.connect();
  let changed = false;
  const original = h.env.pageVariableModeEntries;
  h.env.pageVariableModeEntries = page => {
    if (!changed) { changed = true;h.store.getState().connect(second.env.nativeInspectorPage); }
    return original(page);
  };
  h.connect();assert.equal(h.store.getState().snapshot.hex, '224466');assert.deepEqual(h.errors, []);
});

test('actual Page persistence includes modes and explicit visible state; absence remains absent for old stored scenes', () => {
  const h = fixture(), env = { ...h.env, orderedDocumentPagesForMutation: () => h.env.data.pages,
    normalizedPageBounds: bounds => bounds, prototypePageWithNormalizedDeviceSettings: page => page,
    initialPageIds: ['page-a', 'page-b'], cloneHistoryValue: structuredClone };
  env.buildPersistedPageState = Function('env', `with(env){return (${viewerFunctionSource(source, 'buildPersistedPageState')});}`)(env);
  const saved = env.buildPersistedPageState();
  assert.deepEqual(saved.pages[0].variableModeBySet, h.page.variableModeBySet);assert.notEqual(saved.pages[0].variableModeBySet, h.page.variableModeBySet);
  assert.equal(saved.pages[1].backgroundVisible, false);
});

test('actual cold-restore accepts explicit visibility and empty modes while old scenes retain manifest mode metadata', () => {
  for (const explicit of [true, false]) {
    const h = fixture(), env = { ...h.env, clonePageRecord: structuredClone, cloneHistoryValue: structuredClone,
      initialPageById: h.env.pageById, childrenById: new Map(), normalizedPageBounds: bounds => bounds,
      prototypePageWithNormalizedDeviceSettings: page => page, layersUi: { pruneLayerDisclosurePages() {} },
      isUserVisiblePage: page => !!page, userVisiblePages: () => env.data.pages };
    const restore = Function('env', `with(env){return (${viewerFunctionSource(source, 'applyPersistedPageState')});}`)(env);
    restore({ currentPageId: 'page-a', pages: [{ id: 'page-a', ...(explicit ? { variableModeBySet: [] } : {}) },
      { id: 'page-b', backgroundVisible: true, variableModeBySet: [{ setId: 'colors', modeId: 'dark' }] }] });
    assert.deepEqual(env.data.pages[0].variableModeBySet, explicit ? [] : h.page.variableModeBySet);
    assert.equal(env.data.pages[1].backgroundVisible, true);
    assert.deepEqual(env.data.pages[1].variableModeBySet, [{ setId: 'colors', modeId: 'dark' }]);
    assert.deepEqual(env.data.pages[0].privateMetadata, h.page.privateMetadata);
  }
});
