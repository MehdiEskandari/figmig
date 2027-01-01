import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

import {
  concreteSingleDocumentSelectionId,
  createSelectionShortcutUtils,
  layerTreeNavigationCommandForKey,
  layerTreeRovingFocusId,
  siblingSelectionTarget,
} from './selection-shortcut-utils.js';

test('text-input targeting detects input-like and editable elements', () => {
  const utils = createSelectionShortcutUtils({
    state: {},
    buildLayerTreeForPage: () => null,
    currentPage: () => ({ id: 'page' }),
    selectedDocumentNodeIds: () => [],
    nodeById: new Map(),
    localObjectForId: () => null,
    localObjectEffectivelyLocked: () => false,
  });

  assert.equal(utils.viewerKeyboardIsTextInputTarget({ tagName: 'INPUT' }), true);
  assert.equal(utils.viewerKeyboardIsTextInputTarget({ tagName: 'INPUT', getAttribute: (name) => name === 'role' ? 'application' : null }), false);
  assert.equal(utils.viewerKeyboardIsTextInputTarget({ tagName: 'textarea' }), true);
  assert.equal(utils.viewerKeyboardIsTextInputTarget({ isContentEditable: true }), true);
  assert.equal(utils.viewerKeyboardIsTextInputTarget({ tagName: 'DIV' }), false);
  assert.equal(utils.viewerKeyboardIsTextInputTarget(null), false);
});

test('editing mode suppresses shortcuts through keyboard editable gate', () => {
  const utils = createSelectionShortcutUtils({
    state: { localTextEditor: { id: 't1' } },
    buildLayerTreeForPage: () => null,
    currentPage: () => ({ id: 'page' }),
    selectedDocumentNodeIds: () => [],
    nodeById: new Map(),
    localObjectForId: () => null,
    localObjectEffectivelyLocked: () => false,
  });

  assert.equal(utils.viewerKeyboardHasTextEditingMode(), true);
  assert.equal(utils.viewerShortcutEditableTarget({ tagName: 'DIV' }), true);
});

test('React file and page rename ownership suppresses canvas shortcuts without legacy state fields', () => {
  let renaming = false;
  const utils = createSelectionShortcutUtils({ state: {}, isShellRenaming: () => renaming });
  assert.equal(utils.viewerKeyboardHasTextEditingMode(), false);
  renaming = true;
  assert.equal(utils.viewerShortcutEditableTarget({ tagName: 'DIV' }), true);
  renaming = false;
  assert.equal(utils.viewerShortcutEditableTarget({ tagName: 'DIV' }), false);
});

test('only the canvas application owner claims Tab selection shortcuts', () => {
  const utils = createSelectionShortcutUtils({
    state: {},
    buildLayerTreeForPage: () => null,
    currentPage: () => ({ id: 'page' }),
    selectedDocumentNodeIds: () => [],
    nodeById: new Map(),
    localObjectForId: () => null,
    localObjectEffectivelyLocked: () => false,
  });
  const applicationTarget = {
    getAttribute: (name) => name === 'role' ? 'application' : null,
  };
  const toolbarButton = {
    tagName: 'BUTTON',
    getAttribute: () => null,
  };

  assert.equal(utils.viewerShortcutCanvasApplicationTarget(applicationTarget), true);
  assert.equal(utils.viewerShortcutCanvasApplicationTarget(toolbarButton), false);
  assert.equal(utils.viewerShortcutCanvasApplicationTarget(null), false);
});

test('Layers arrow navigation requires live sidebar focus instead of stale selection state', () => {
  const utils = createSelectionShortcutUtils({
    state: { layerKeyboardNavigationActive: true, sidebarTab: 'layers' },
    buildLayerTreeForPage: () => null,
    currentPage: () => ({ id: 'page' }),
    selectedDocumentNodeIds: () => [],
    nodeById: new Map(),
    localObjectForId: () => null,
    localObjectEffectivelyLocked: () => false,
  });
  const canvasTarget = { closest: () => null };
  const layersTarget = {
    closest(selector) {
      return selector === '#sidebar-panel .layer-tree[role="treegrid"][aria-label="Layers"]'
        ? this
        : null;
    },
  };
  const headerTarget = {
    closest(selector) {
      return selector === '#sidebar-panel-header' ? this : null;
    },
  };

  assert.equal(utils.viewerShortcutLayerNavigationTarget(canvasTarget), false);
  assert.equal(utils.viewerShortcutLayerNavigationTarget(layersTarget), true);
  assert.equal(utils.viewerShortcutLayerNavigationTarget(headerTarget), false);
});

test('Layers maps its six navigation keys and resolves one roving row', () => {
  assert.equal(layerTreeNavigationCommandForKey('ArrowDown'), 'layer.navigate-down');
  assert.equal(layerTreeNavigationCommandForKey('ArrowUp'), 'layer.navigate-up');
  assert.equal(layerTreeNavigationCommandForKey('ArrowRight'), 'layer.expand-or-enter');
  assert.equal(layerTreeNavigationCommandForKey('ArrowLeft'), 'layer.collapse-or-parent');
  assert.equal(layerTreeNavigationCommandForKey('Home'), 'layer.navigate-first');
  assert.equal(layerTreeNavigationCommandForKey('End'), 'layer.navigate-last');
  assert.equal(layerTreeNavigationCommandForKey('Enter'), '');
  assert.equal(layerTreeRovingFocusId(['root', 'child'], 'child'), 'child');
  assert.equal(layerTreeRovingFocusId(['root', 'child'], 'missing'), 'root');
  assert.equal(layerTreeRovingFocusId([], 'missing'), '');
});

test('selection commands route from active layer-tree ids and fallback to selectedId', () => {
  const state = { selectedId: 'doc-fallback' };
  const byId = new Map([
    ['doc-fallback', { id: 'doc-fallback' }],
    ['doc-a', { id: 'doc-a' }],
  ]);
  const utils = createSelectionShortcutUtils({
    state,
    buildLayerTreeForPage: () => ({ id: 'unused' }),
    currentPage: () => ({ id: 'page' }),
    selectedDocumentNodeIds: () => ['doc-a', 'doc-b'],
    nodeById: byId,
    localObjectForId: () => null,
    localObjectEffectivelyLocked: () => false,
  });

  assert.deepEqual(utils.selectedDocumentCommandIds(), ['doc-a', 'doc-b']);
  assert.equal(utils.selectedPrimaryDocumentCommandId(), 'doc-a');
});

test('concrete document selections bypass the instance-expanded Layers tree', () => {
  const state = {
    selectedId: 'doc-a',
    selectedLayerTreeIds: ['doc-a', 'doc-b', 'doc-a'],
  };
  const byId = new Map([
    ['doc-a', { id: 'doc-a' }],
    ['doc-b', { id: 'doc-b' }],
  ]);
  let layerTreeBuilds = 0;
  const utils = createSelectionShortcutUtils({
    state,
    buildLayerTreeForPage: () => {
      layerTreeBuilds += 1;
      return { byId: new Map() };
    },
    currentPage: () => ({ id: 'page' }),
    selectedDocumentNodeIds: () => {
      throw new Error('concrete selections must not need virtual-row resolution');
    },
    nodeById: byId,
    localObjectForId: () => null,
    localObjectEffectivelyLocked: () => false,
  });

  assert.deepEqual(utils.selectedDocumentCommandIds(), ['doc-a', 'doc-b']);
  assert.equal(layerTreeBuilds, 0);
});

test('single concrete Inspector selection bypasses virtual and mixed tree resolution', () => {
  const page = { id: 'page-a' };
  const nodeById = new Map([
    ['doc-a', { id: 'doc-a', pageId: 'page-a' }],
    ['doc-b', { id: 'doc-b', pageId: 'page-b' }],
  ]);
  assert.equal(concreteSingleDocumentSelectionId({
    selectedId: 'doc-a',
    selectedLayerTreeId: 'doc-a',
    selectedLayerTreeIds: ['doc-a'],
  }, nodeById, page), 'doc-a');
  assert.equal(concreteSingleDocumentSelectionId({
    selectedId: 'doc-a',
    selectedLayerTreeId: 'virtual:doc-a:child',
    selectedLayerTreeIds: ['virtual:doc-a:child'],
  }, nodeById, page), '');
  assert.equal(concreteSingleDocumentSelectionId({
    selectedLayerTreeIds: ['doc-a', 'doc-b'],
  }, nodeById, page), '');
  assert.equal(concreteSingleDocumentSelectionId({
    selectedId: 'doc-b',
    selectedLayerTreeId: 'doc-b',
    selectedLayerTreeIds: ['doc-b'],
  }, nodeById, page), '');
  assert.equal(concreteSingleDocumentSelectionId({
    activeLocalObjectId: 'local-a',
    selectedLayerTreeIds: ['doc-a'],
  }, nodeById, page), '');
});

test('virtual Layers rows retain the selection-target tree fallback', () => {
  const state = {
    selectedId: 'instance-a',
    selectedLayerTreeIds: ['virtual:instance-a:child'],
  };
  const byId = new Map([
    ['instance-a', { id: 'instance-a' }],
  ]);
  let layerTreeBuilds = 0;
  const layerTree = {
    byId: new Map([
      ['virtual:instance-a:child', { layerSelectionTargetId: 'instance-a' }],
    ]),
  };
  const utils = createSelectionShortcutUtils({
    state,
    buildLayerTreeForPage: () => {
      layerTreeBuilds += 1;
      return layerTree;
    },
    currentPage: () => ({ id: 'page' }),
    selectedDocumentNodeIds: (activeLayerTree) => (
      [activeLayerTree.byId.get('virtual:instance-a:child').layerSelectionTargetId]
    ),
    nodeById: byId,
    localObjectForId: () => null,
    localObjectEffectivelyLocked: () => false,
  });

  assert.deepEqual(utils.selectedDocumentCommandIds(), ['instance-a']);
  assert.equal(layerTreeBuilds, 1);
});

test('selection commands fallback to state.selectedId when layer-tree list is empty', () => {
  const byId = new Map([
    ['doc-fallback', { id: 'doc-fallback' }],
  ]);
  const utils = createSelectionShortcutUtils({
    state: { selectedId: 'doc-fallback' },
    buildLayerTreeForPage: () => ({ id: 'unused' }),
    currentPage: () => ({ id: 'page' }),
    selectedDocumentNodeIds: () => [],
    nodeById: byId,
    localObjectForId: () => null,
    localObjectEffectivelyLocked: () => false,
  });

  assert.deepEqual(utils.selectedDocumentCommandIds(), ['doc-fallback']);
  assert.equal(utils.selectedPrimaryDocumentCommandId(), 'doc-fallback');
});

test('Tab collapses same-parent multi-selection to Figma terminal siblings', () => {
  const siblings = ['frame-a', 'frame-b', 'connector-a', 'connector-b'];
  const selected = ['frame-a', 'frame-b', 'connector-a', 'connector-b'];

  assert.equal(siblingSelectionTarget(selected, siblings, 1), 'connector-b');
  assert.equal(siblingSelectionTarget(selected, siblings, -1), 'frame-a');
  assert.equal(siblingSelectionTarget(['frame-a'], siblings, 1), 'frame-b');
  assert.equal(siblingSelectionTarget(['frame-a'], siblings, -1), 'connector-b');
  assert.equal(siblingSelectionTarget(['missing'], siblings, 1), null);
});

test('selected local command ids de-duplicate and ignore locked objects', () => {
  const localObjects = new Map([
    ['local-1', { id: 'local-1' }],
    ['local-2', { id: 'local-2' }],
    ['local-3', { id: 'local-3', locked: true }],
  ]);
  const utils = createSelectionShortcutUtils({
    state: {
      selectedLayerTreeIds: ['t1', 't2', 't2'],
      activeLocalObjectId: 'local-3',
    },
    buildLayerTreeForPage: () => ({
      byId: new Map([
        ['t1', { layerSelectionKind: 'local', layerLocalObjectId: 'local-1' }],
        ['t2', { layerSelectionKind: 'local', layerLocalObjectId: 'local-1' }],
      ]),
    }),
    currentPage: () => ({ id: 'page' }),
    selectedDocumentNodeIds: () => [],
    nodeById: new Map(),
    localObjectForId: (id) => localObjects.get(id),
    localObjectEffectivelyLocked: (obj) => !!obj?.locked,
  });

  assert.deepEqual(utils.selectedLocalCommandIds(), ['local-1']);
  assert.equal(utils.selectedLocalCommandId(), null);
});

test('modifier helpers match the non-mac key intent in this environment', () => {
  const utils = createSelectionShortcutUtils({
    state: {},
    buildLayerTreeForPage: () => null,
    currentPage: () => ({ id: 'page' }),
    selectedDocumentNodeIds: () => [],
    nodeById: new Map(),
    localObjectForId: () => null,
    localObjectEffectivelyLocked: () => false,
  });

  if (utils.viewerShortcutIsMacPlatform()) {
    assert.equal(utils.viewerShortcutPrimaryModifier({ ctrlKey: false, metaKey: true }), true);
    assert.equal(utils.viewerShortcutPrimaryModifier({ ctrlKey: true, metaKey: true }), false);
  } else {
    assert.equal(utils.viewerShortcutPrimaryModifier({ ctrlKey: true, metaKey: false }), true);
    assert.equal(utils.viewerShortcutPrimaryModifier({ ctrlKey: true, metaKey: true }), false);
  }
  assert.equal(utils.viewerShortcutNoPrimaryModifier({ ctrlKey: false, metaKey: false }), true);
  assert.equal(utils.viewerShortcutNoPrimaryModifier({ ctrlKey: true, metaKey: false }), false);
  assert.deepEqual(utils.viewerShortcutLayerNavigationOptions({ shiftKey: true }), { range: true });
  assert.deepEqual(utils.viewerShortcutLayerNavigationOptions({ shiftKey: false }), { range: false });
  assert.deepEqual(utils.viewerShortcutLayerNavigationOptions(null), { range: false });
  assert.equal(utils.viewerShortcutDirectionalKey({ key: 'ArrowRight', code: 'ArrowRight' }), 'ArrowRight');
  assert.equal(utils.viewerShortcutDirectionalKey({ key: '\u001d', code: 'ArrowRight' }), 'ArrowRight');
  assert.equal(utils.viewerShortcutDirectionalKey({ key: 'x', code: 'ArrowRight' }), '');
});

test('primary R resolves rename for one document, local, or virtual Layers row', () => {
  const state = {
    sidebarTab: 'layers',
    selectedId: 'doc-1',
    selectedLayerTreeId: 'doc-1',
    selectedLayerTreeIds: ['doc-1'],
  };
  const utils = createSelectionShortcutUtils({
    state,
    buildLayerTreeForPage: () => ({
      byId: new Map([['doc-1', { id: 'doc-1', layerSelectionKind: 'document' }]]),
    }),
    currentPage: () => ({ id: 'page' }),
    selectedDocumentNodeIds: () => ['doc-1'],
    nodeById: new Map([['doc-1', { id: 'doc-1' }]]),
    localObjectForId: () => null,
    localObjectEffectivelyLocked: () => false,
  });
  const primaryEvent = utils.viewerShortcutIsMacPlatform()
    ? { key: 'r', code: 'KeyR', metaKey: true, ctrlKey: false }
    : { key: 'r', code: 'KeyR', metaKey: false, ctrlKey: true };

  assert.equal(utils.viewerShortcutLayerRenameCommand(primaryEvent), 'layer.rename-selected');
  assert.equal(utils.viewerShortcutLayerRenameCommand({ key: 'r', code: 'KeyR' }), '');

  state.selectedLayerTreeId = 'local-1';
  state.selectedLayerTreeIds = ['local-1'];
  const localUtils = createSelectionShortcutUtils({
    state,
    buildLayerTreeForPage: () => ({
      byId: new Map([
        ['local-1', { id: 'local-1', layerSelectionKind: 'local', layerLocalObjectId: 'object-1' }],
        ['virtual-1', { id: 'virtual-1', layerVirtual: true }],
      ]),
    }),
    currentPage: () => ({ id: 'page' }),
    selectedDocumentNodeIds: () => [],
    nodeById: new Map(),
    localObjectForId: () => null,
    localObjectEffectivelyLocked: () => false,
  });
  assert.equal(localUtils.viewerShortcutLayerRenameCommand(primaryEvent), 'layer.rename-selected');
  state.selectedLayerTreeId = 'virtual-1';
  state.selectedLayerTreeIds = ['virtual-1'];
  assert.equal(localUtils.viewerShortcutLayerRenameCommand(primaryEvent), 'layer.rename-selected');

  state.sidebarTab = 'assets';
  assert.equal(localUtils.viewerShortcutLayerRenameCommand(primaryEvent), '');
  state.sidebarTab = 'layers';
  state.selectedLayerTreeIds = ['doc-1', 'doc-2'];
  assert.equal(localUtils.viewerShortcutLayerRenameCommand(primaryEvent), '');
});

test('Layers search follows visible children without changing saved disclosure', async () => {
  const source = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const tree = {
    byId: new Map([['frame', { id: 'frame', parentId: 'root' }]]),
    childrenById: new Map([['frame', ['first', 'second', 'filtered-out']]]),
  };
  const state = { sidebarTab: 'layers', pageId: 'p', query: 'match', visibleTreeIds: ['root', 'frame', 'second', 'first'] };
  const visits = [], writes = [];
  let expanded = false;
  const env = {
    state, currentPage: () => ({ id: 'p' }), buildLayerTreeForPage: () => tree,
    currentLayerSelectionId: () => 'frame', displayLayerOrder: ids => [...ids].reverse(),
    layersUi: { hasExpandedLayer: () => expanded, changeLayerDisclosure: patch => writes.push(patch) },
    persistSidebarUiPrefs: () => writes.push('persist'), renderSidebarPanel: () => writes.push('render'),
    navigateLayerTreeSelection: id => visits.push(id),
    setMixedSceneCommandSelection: (ids, options) => visits.push([ids, options.primaryTreeId]),
  };
  const run = Function(...Object.keys(env), viewerFunctionSource(source, 'runLayerNavigationShortcutCommand')
    + '\nreturn runLayerNavigationShortcutCommand;')(...Object.values(env));
  for (expanded of [false, true]) {
    assert.equal(run('layer.expand-or-enter', { key: 'ArrowRight' }), true);
    assert.equal(run('layer.expand-or-enter', { key: 'Enter' }), true);
    assert.equal(run('layer.collapse-or-parent', { key: 'ArrowLeft' }), true);
    assert.deepEqual(visits.splice(0), ['second', [['second', 'first'], 'second'], 'root']);
    assert.deepEqual(writes, []);
  }
  state.query = '';
  expanded = false;
  assert.equal(run('layer.expand-or-enter', { key: 'ArrowRight' }), true);
  assert.deepEqual(writes, [{ pageId: 'p', add: ['frame'] }, 'persist', 'render']);
  assert.deepEqual(visits, []);
});

test('editor shortcut resolver preserves plain R as the rectangle tool', async () => {
  const source = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const locationStateSource = source.slice(
    source.indexOf('function applyViewerLocationState(options = {})'),
    source.indexOf('function setFileName('),
  );
  assert.match(source, /const layerRenameCommand = viewerShortcutLayerRenameCommand\(event\);/);
  assert.match(source, /if \(noPrimary && !event\.altKey && !event\.shiftKey && key === 'r'\) return 'tool\.rectangle';/);
  assert.match(source, /event\.key === 'Enter'[\s\S]*?&& layerNavigationTarget\) return 'layer\.expand-or-enter';/);
  assert.match(source, /childIds\.length && !matchingRows && !layersUi\.hasExpandedLayer\(state\.pageId, currentId\)[\s\S]*?event\?\.key !== 'Enter'[\s\S]*?renderSidebarPanel\(\)/);
  assert.match(locationStateSource, /selectionController\.commit\(/);
  assert.match(locationStateSource, /resolveViewerLayerTreeSelection\(/);
  assert.match(locationStateSource, /expandLayerSelectionTrail\(layerTree, restoredLayerTreeId\)/);
  assert.doesNotMatch(locationStateSource, /expandSelectionTrail\(nextSelectedId\)/);
  assert.doesNotMatch(source, /event\.key === 'Enter'[\s\S]{0,180}return 'layer\.rename-selected'/);
});
