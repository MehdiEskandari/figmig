import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { layerDisclosureStateForStorage, readLayerDisclosureState } from './layer-disclosure-state.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.resolve(here, '..', 'viewer-app.js'), 'utf8');
const { outputFiles } = await build({ entryPoints: [path.resolve(here, '../src/features/layers/store.ts')], bundle: true, write: false, platform: 'node', format: 'esm' });
const { createLayersStore } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

function functionSource(name) {
  const start = viewerSource.indexOf(`function ${name}(`);
  const end = viewerSource.indexOf('\n    }', start + 24);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${name} boundary must exist`);
  return viewerSource.slice(start, end + '\n    }'.length);
}

// Execute the retained native command owner against the actual UI store. Engine
// selection/model operations are observed commands; this is not browser parity.
function navigationHarness() {
  const store = createLayersStore(), calls = [];
  const state = { sidebarTab: 'layers', pageId: 'page-a', selectedId: 'parent', selectedLayerTreeIds: ['parent'], visibleTreeIds: [], sidebarWidth: 240, inspectorWidth: 240, sidebarPagesHeight: 160 };
  const nodes = [{ id: 'parent', parentId: null }, { id: 'first', parentId: 'parent' }, { id: 'second', parentId: 'parent' }, { id: 'last', parentId: null }];
  const tree = { byId: new Map(nodes.map(node => [node.id, node])), childrenById: new Map([['parent', ['first', 'second']]]) };
  let selection = { primaryId: 'parent', directIds: ['parent'], paintedIds: ['parent'], ancestorIds: [], focusOwned: false };
  const select = (ids, options = {}) => {
    state.selectedLayerTreeIds = [...ids]; state.selectedId = ids[0];
    selection = { ...selection, primaryId: ids[0], directIds: [...ids], paintedIds: [...ids], ancestorIds: ids.some(id => id === 'first' || id === 'second') ? ['parent'] : [] };
    calls.push(['selection', [...ids], options]); store.getState().publishSelection();
  };
  const layersUi = {
    beginLayerRename: id => store.getState().beginRename(id),
    publishLayersTree: () => store.getState().publishTree(),
    hasExpandedLayer: (...args) => store.getState().hasExpanded(...args),
    changeLayerDisclosure: (...args) => store.getState().changeDisclosure(...args),
    serializeLayerDisclosure: () => store.getState().serializeDisclosure(),
    restoreLayerDisclosure: entries => store.getState().restoreDisclosure(entries),
  };
  const runtime = vm.createContext({
    state, layersUi, Map, Set, tree, nodeById: tree.byId, componentBrowserInfoById: new Map(),
    currentPage: () => ({ id: state.pageId }), buildLayerTreeForPage: () => tree,
    currentLayerSelectionId: () => selection.primaryId,
    navigateLayerTreeSelection: (id, ignored, options) => select([id], options),
    navigateSelection: id => select([id]),
    setMixedSceneCommandSelection: (ids, options) => select(ids, options),
    displayLayerOrder: ids => [...ids],
    viewerShortcutLayerNavigationOptions: event => ({ range: !!event?.shiftKey, additive: !!(event?.metaKey || event?.ctrlKey) }),
    renderSidebarPanel: () => { calls.push('render'); store.getState().publishTree(); },
    persistSidebarUiPrefs: () => calls.push('persist'),
    getLayersContext: () => ({ active: true }),
    focusCanvasApplicationTarget: () => calls.push('canvas-focus'),
    sidebarLayerDragAudit: { clickCount: 0, modifierClickCount: 0 },
    publishScenePerformanceAuditSnapshot() {},
    viewerSessionAllowsMutation: () => true,
    pageById: new Map([['page-a', {}], ['page-b', {}]]),
  });
  for (const name of ['runLayerNavigationShortcutCommand', 'runLayersCommand', 'seedExpanded',
    'layerSelectionTrail', 'expandLayerSelectionTrail', 'beginLayerRename']) {
    vm.runInContext(functionSource(name), runtime);
  }
  store.getState().connect({
    context: () => ({ scopeKey: 'document', pageId: state.pageId, active: true, query: '' }),
    tree(expanded) {
      const rows = nodes.filter(node => !node.parentId || expanded.includes(node.parentId)).map(node => ({
        ...node, depth: node.parentId ? 1 : 0, name: node.id, sourceId: node.id, owner: 'document', glyph: { kind: 'static', key: 'frame' },
        hasChildren: node.id === 'parent', expanded: expanded.includes(node.id), mask: false, accent: false,
        visibility: 'visible', lock: 'unlocked', directlyHidden: false, directlyLocked: false,
        canRename: true, canDrag: true, canLock: true, canChangeVisibility: true,
      }));
      return { rows, totalCount: nodes.length, empty: null, validExpandedIds: expanded.filter(id => ['parent', 'page-a', 'page-b'].includes(id)), selection };
    },
    selection: () => selection,
    run: command => runtime.runLayersCommand(command),
    dragIds: () => [], resolveDrop: () => null,
    persistDisclosure: () => calls.push('persist'),
    treePublished: ids => { state.visibleTreeIds = [...ids]; },
    focusCanvas: () => calls.push('canvas-focus'),
  });
  runtime.seedExpanded(state.pageId); store.getState().publishTree();
  return { store, state, calls, runtime, select, layersUi, run: (command, event) => runtime.runLayerNavigationShortcutCommand(command, event), focusOwned(value) { selection = { ...selection, focusOwned: value }; store.getState().publishSelection(); } };
}

test('native pointer selection and React roving focus keep separate focus owners', () => {
  const h = navigationHarness();
  assert.equal(h.store.getState().select('last'), true);
  assert.equal(h.calls.filter(value => value === 'canvas-focus').length, 1);
  assert.equal(h.store.getState().focus.target, 'none');
  assert.deepEqual([...h.store.getState().rows.values()].filter(row => row.tabIndex === 0).map(row => row.id), ['last']);
  assert.equal(h.store.getState().rows.get('last').selected, true);
  h.focusOwned(true);
  assert.equal(h.store.getState().focus.target, 'row'); assert.equal(h.store.getState().focus.id, 'last');
  const ticket = h.store.getState().focus.sequence; h.store.getState().consumeFocus(ticket);
  assert.equal(h.store.getState().isFocusCurrent(ticket), false);
});

test('Layers focus gates arrows while canvas focus retains native nudge and frame navigation commands', () => {
  const shortcut = functionSource('shortcutCommandForKeydown');
  assert.match(shortcut, /const layerNavigationTarget = viewerShortcutLayerNavigationTarget\(event\.target\)/);
  assert.match(shortcut, /directionalKey[\s\S]*?\(selectedDocumentCommandIds\(\)\.length \|\| selectedLocalCommandIds\(\)\.length\)[\s\S]*?&& !layerNavigationTarget/);
  assert.match(shortcut, /if \(layerNavigationTarget\) \{[\s\S]*?layerTreeNavigationCommandForKey\(directionalKey \|\| event\.key\)/);
  assert.match(shortcut, /!layerNavigationTarget && event\.key === 'Home'/);
  assert.match(shortcut, /!layerNavigationTarget && event\.key === 'End'/);
  const row = fs.readFileSync(path.resolve(here, '../src/components/molecules/LayersRow.tsx'), 'utf8');
  assert.match(row, /tabIndex=\{row\.tabIndex\}/); assert.match(row, /aria-selected=\{row\.selected\}/);
  assert.match(functionSource('renderLayers'), /layersUi\.publishLayersTree\(\)/);
});

test('pointer disclosure persists once and requests canvas focus without mutating engine selection', () => {
  const h = navigationHarness(); h.calls.length = 0;
  h.store.getState().toggleDisclosure('parent');
  assert.equal(h.store.getState().hasExpanded('page-a', 'parent'), true);
  assert.deepEqual(h.state.visibleTreeIds, ['parent', 'first', 'second', 'last']);
  assert.equal(h.calls.filter(value => value === 'persist').length, 1);
  assert.equal(h.calls.some(value => Array.isArray(value) && value[0] === 'selection'), false);
  assert.equal(h.store.getState().focus.target, 'canvas');
  h.store.getState().applyCanvasFocus(h.store.getState().focus.sequence);
  assert.equal(h.calls.filter(value => value === 'canvas-focus').length, 1);
});

test('native persistence, restore and seed use the page-scoped React disclosure owner', () => {
  const h = navigationHarness(), storage = new Map();
  Object.assign(h.runtime, {
    window: { localStorage: { setItem: (key, value) => storage.set(key, value), getItem: key => storage.get(key) } },
    buildSidebarUiPrefsKey: () => 'sidebar',
    normalizedSidebarWidth: value => value, normalizedInspectorWidth: value => value, normalizedSidebarPagesHeight: value => value,
    layerDisclosureStateForStorage, readLayerDisclosureState,
    layerDisclosureValidPageIds: () => new Set(['page-a', 'page-b']),
    CONST: { SIDEBAR_MIN_WIDTH: 100, INSPECTOR_MIN_WIDTH: 100, SIDEBAR_PAGES_MIN_HEIGHT: 50 },
  });
  vm.runInContext(`${functionSource('persistSidebarUiPrefs')}\n${functionSource('restoreSidebarUiPrefs')}`, h.runtime);
  h.layersUi.changeLayerDisclosure({ pageId: 'page-a', add: ['parent'] });
  h.layersUi.changeLayerDisclosure({ pageId: 'page-b', add: ['other-parent'] });
  h.runtime.persistSidebarUiPrefs();
  const saved = JSON.parse(storage.get('sidebar'));
  assert.deepEqual(saved.layerDisclosure.pages, { 'page-a': ['page-a', 'parent'], 'page-b': ['other-parent'] });
  const prefs = JSON.parse(storage.get('sidebar'));
  for (const invalid of [0, null, -20, '']) {
    storage.set('sidebar', JSON.stringify({ ...prefs, sidebarPagesHeight: invalid }));
    h.state.sidebarPagesHeight = 180;
    h.runtime.restoreSidebarUiPrefs();
    assert.equal(h.state.sidebarPagesHeight, 180, 'old invalid heights do not hide an expanded Pages list');
  }
  storage.set('sidebar', JSON.stringify(prefs));
  h.layersUi.restoreLayerDisclosure([]); h.runtime.restoreSidebarUiPrefs();
  assert.equal(h.layersUi.hasExpandedLayer('page-a', 'parent'), true);
  assert.equal(h.layersUi.hasExpandedLayer('page-b', 'other-parent'), true);
  assert.equal(h.layersUi.hasExpandedLayer('page-a', 'page-a'), true);
  h.state.pageId = 'page-b'; h.runtime.seedExpanded('page-b');
  assert.equal(h.layersUi.hasExpandedLayer('page-a', 'parent'), true);
  assert.equal(h.layersUi.hasExpandedLayer('page-b', 'page-b'), true);
  assert.doesNotMatch(functionSource('createLocalHistorySnapshot'), /expanded|layerDisclosure/);
  assert.match(functionSource('restoreLocalHistorySnapshot'), /renderSidebar(?:Panel)?\(\)/);
  assert.match(viewerSource, /window\.addEventListener\('pagehide', persistSidebarUiPrefs\)/);
  assert.doesNotMatch(viewerSource, /state\.expanded\b/);
});

test('native arrow navigation consumes boundaries and forwards range modifiers without nudging', () => {
  const h = navigationHarness(); h.calls.length = 0;
  assert.equal(h.run('layer.navigate-up', { key: 'ArrowUp' }), true);
  assert.equal(h.calls.length, 0);
  assert.equal(h.run('layer.navigate-down', { key: 'ArrowDown', shiftKey: true }), true);
  assert.deepEqual(h.state.selectedLayerTreeIds, ['last']);
  assert.equal(h.calls.at(-1)[2].range, true);
  const length = h.calls.length;
  assert.equal(h.run('layer.navigate-down', { key: 'ArrowDown' }), true); assert.equal(h.calls.length, length);
  assert.equal(h.run('layer.navigate-first', { key: 'Home' }), true); assert.equal(h.state.selectedId, 'parent');
  assert.equal(h.run('layer.navigate-last', { key: 'End' }), true); assert.equal(h.state.selectedId, 'last');
});

test('ArrowRight expands then selects the first child, while Enter selects all direct peers', () => {
  const h = navigationHarness(); h.calls.length = 0;
  assert.equal(h.run('layer.expand-or-enter', { key: 'ArrowRight' }), true);
  assert.equal(h.state.selectedId, 'parent'); assert.equal(h.layersUi.hasExpandedLayer('page-a', 'parent'), true);
  assert.deepEqual(h.calls, ['persist', 'render']);
  assert.equal(h.run('layer.expand-or-enter', { key: 'ArrowRight' }), true);
  assert.deepEqual(h.state.selectedLayerTreeIds, ['first']);
  h.select(['parent']); h.layersUi.changeLayerDisclosure({ pageId: 'page-a', remove: ['parent'] }); h.store.getState().publishTree(); h.calls.length = 0;
  assert.equal(h.run('layer.expand-or-enter', { key: 'Enter' }), true);
  assert.deepEqual(h.state.selectedLayerTreeIds, ['first', 'second']);
  const options = h.calls.find(value => Array.isArray(value) && value[0] === 'selection')[2];
  assert.equal(options.allowNonMovable, true); assert.equal(options.layerKeyboardNavigationActive, true);
  assert.equal(options.primaryTreeId, 'first'); assert.equal(options.center, false);
});

test('ArrowLeft collapses then moves to the parent; leaf boundaries and rename remain native commands', () => {
  const h = navigationHarness();
  h.layersUi.changeLayerDisclosure({ pageId: 'page-a', add: ['parent'] }); h.store.getState().publishTree(); h.calls.length = 0;
  assert.equal(h.run('layer.collapse-or-parent', { key: 'ArrowLeft' }), true);
  assert.equal(h.layersUi.hasExpandedLayer('page-a', 'parent'), false); assert.deepEqual(h.calls, ['persist', 'render']);
  h.layersUi.changeLayerDisclosure({ pageId: 'page-a', add: ['parent'] }); h.store.getState().publishTree(); h.select(['first']);
  assert.equal(h.run('layer.collapse-or-parent', { key: 'ArrowLeft' }), true); assert.equal(h.state.selectedId, 'parent');
  h.select(['last']); const count = h.calls.length;
  assert.equal(h.run('layer.expand-or-enter', { key: 'ArrowRight' }), true); assert.equal(h.calls.length, count);
  assert.equal(h.run('layer.rename-selected'), true); assert.equal(h.store.getState().rename.id, 'last');
  h.store.getState().cancelRename(); h.state.selectedLayerTreeIds = ['first', 'second'];
  assert.equal(h.run('layer.rename-selected'), false); assert.equal(h.store.getState().rename, null);
});

test('vertical navigation follows the nearest visible parent when a selected row is collapsed', () => {
  const h = navigationHarness();
  h.store.getState().toggleDisclosure('parent');
  h.select(['second']);
  h.store.getState().toggleDisclosure('parent');
  assert.equal(h.state.selectedId, 'second', 'collapsing should not change canvas selection');
  assert.equal(h.run('layer.navigate-up', { key: 'ArrowUp' }), true, 'first visible group owns the boundary');
  assert.equal(h.state.selectedId, 'second');
  assert.equal(h.run('layer.navigate-down', { key: 'ArrowDown' }), true);
  assert.equal(h.state.selectedId, 'last');
});

test('arrow navigation works on the tab-focused row with no existing canvas selection', () => {
  const h = navigationHarness();
  h.select([]);
  const target = { closest: () => ({ dataset: { nodeId: 'parent' } }) };
  assert.equal(h.run('layer.navigate-down', { key: 'ArrowDown', target }), true);
  assert.equal(h.state.selectedId, 'last');
});

test('rename reveals a selected child of a collapsed group and targets the child', () => {
  const h = navigationHarness();
  h.store.getState().toggleDisclosure('parent');
  h.select(['second']);
  h.store.getState().toggleDisclosure('parent');
  assert.equal(h.store.getState().rows.has('second'), false);
  assert.equal(h.run('layer.rename-selected'), true);
  assert.equal(h.store.getState().rename.id, 'second');
  assert.deepEqual(h.state.selectedLayerTreeIds, ['second']);
  assert.equal(h.layersUi.hasExpandedLayer('page-a', 'parent'), true);
  h.store.getState().cancelRename();
  h.store.getState().toggleDisclosure('parent');
  assert.equal(h.runtime.beginLayerRename('second'), true, 'canvas context menu shares the same reveal');
  assert.equal(h.store.getState().rename.id, 'second');
});

test('direct text edit and drag focus publish only the missing branch or row highlight', () => {
  const h = navigationHarness();
  const publications = [];
  Object.assign(h.layersUi, {
    publishLayersTree() { publications.push('tree'); h.store.getState().publishTree(); },
    publishLayersSelection() { publications.push('selection'); h.store.getState().publishSelection(); },
  });
  Object.assign(h.runtime, {
    selectionController: { commit(next) { Object.assign(h.state, next); } },
    captureInspectorSelectionState: () => ({}), setAutoLayoutHover() {}, rememberTextToolTypography() {},
    getLayersContext: () => ({ active: true }),
    syncSelectionSurfaces() { assert.fail('the gesture already owns the canvas and inspector'); },
  });
  for (const name of ['selectionTrail', 'expandSelectionTrail', 'focusDocumentSelection']) {
    vm.runInContext(functionSource(name), h.runtime);
  }
  assert.equal(h.runtime.focusDocumentSelection('second', { render: false, scroll: true }), true);
  assert.deepEqual(publications, ['tree']);
  assert.equal(h.state.visibleTreeIds.includes('second'), true);
  assert.equal(h.state.pendingScrollNodeId, 'second');
  h.runtime.focusDocumentSelection('first', { render: false, scroll: true });
  assert.equal(h.state.pendingScrollNodeId, 'first');
  h.runtime.focusDocumentSelection('first', { render: false, scroll: false });
  assert.deepEqual(publications, ['tree', 'selection']);
});

test('selecting a large expanded frame reads disclosure only on containers and terminates cyclic links', () => {
  const h = navigationHarness();
  const tree = h.runtime.tree;
  const children = Array.from({ length: 2048 }, (_, i) => 'leaf-' + i);
  for (const id of children) tree.byId.set(id, { id, parentId: 'parent' });
  tree.childrenById.set('parent', [...children, 'parent']);
  let checks = 0;
  h.layersUi.hasExpandedLayer = () => { checks++; return true; };
  for (const name of ['currentDirectLayerSelectionIdSet', 'addExpandedLayerSelectionDescendants', 'currentLayerSelectionIdSet']) {
    vm.runInContext(functionSource(name), h.runtime);
  }
  assert.equal(h.runtime.currentLayerSelectionIdSet(tree, 'parent').size, children.length + 1);
  assert.equal(checks, 1);
  tree.byId.get('parent').parentId = children[0];
  assert.deepEqual([...h.runtime.layerSelectionTrail(tree, children[0])], [children[0], 'parent']);
});
