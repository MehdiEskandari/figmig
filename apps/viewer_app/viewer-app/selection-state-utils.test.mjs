import assert from 'node:assert/strict';
import test from 'node:test';

import { createSelectionController } from '../state/selection-controller.js';
import './layer-selection-contract.test.mjs';
import { createSelectionStateUtils } from './selection-state-utils.js';

function createUtils(overrides = {}) {
  const commitCalls = [];
  const expansionCalls = [];
  const syncCalls = [];
  const syncCanvasCalls = [];
  const localObjectById = new Map(
    [
      ['local-1', { id: 'local-1', pageId: 'page', kind: 'frame' }],
      ['local-2', { id: 'local-2', pageId: 'page', kind: 'rectangle' }],
    ],
  );
  const documentById = new Map([
    ['doc-1', { id: 'doc-1', pageId: 'page', type: 'RECTANGLE' }],
    ['doc-2', { id: 'doc-2', pageId: 'page', type: 'ELLIPSE' }],
  ]);

  const state = {
    selectedLayerTreeIds: ['layer-a', 'layer-b'],
    activeLocalObjectId: null,
    pageId: 'page',
    sidebarTab: 'layers',
    localPointDrag: null,
    selectedId: null,
    selectedLayerTreeId: null,
    localObjects: [],
    localHistory: [],
  };

  const layerTree = {
    byId: new Map([
      ['layer-a', { layerSelectionKind: 'local', layerLocalObjectId: 'local-1' }],
      ['layer-b', { layerSelectionKind: 'document', layerLocalObjectId: '' }],
      ['doc-1', { layerSelectionKind: 'document', layerSelectionTargetId: 'doc-1' }],
      ['doc-2', { layerSelectionKind: 'document', layerSelectionTargetId: 'doc-2' }],
    ]),
  };

  const utils = createSelectionStateUtils({
    state,
    el: {},
    buildLayerTreeForPage: () => layerTree,
    currentPage: () => ({ id: 'page' }),
    nodeById: documentById,
    documentNodeSelectableForMove: (node) => !!node,
    localObjectIdFromLayerTreeId: (treeId) => ({
      'layer-a': 'local-2',
      'layer-b': 'local-2',
    }[treeId] || (treeId.startsWith('local-local-') ? treeId.slice('local-'.length) : '')),
    localObjectForId: (id) => localObjectById.get(id) || null,
    clearSelectionHitCycle: () => {
      syncCalls.push('clearSelectionHitCycle');
    },
    expandLayerSelectionTrail: (tree, layerId) => {
      expansionCalls.push({ tree, layerId });
      syncCalls.push('expandLayerSelectionTrail');
    },
    expandSelectionTrail: (nodeId) => {
      expansionCalls.push({ nodeId });
      syncCalls.push('expandSelectionTrail');
    },
    localObjectLookupForPage: () => new Map(localObjectById),
    localObjectSelectableForMove: (obj) => !!obj && obj.id !== 'local-2',
    renderSidebarPanel: () => {
      syncCalls.push('renderSidebarPanel');
    },
    updateLayerSelectionDom: () => {
      syncCalls.push('updateLayerSelectionDom');
    },
    renderQuickToolbar: () => {
      syncCalls.push('renderQuickToolbar');
    },
    refreshSelectionChromeFast: () => {
      syncCalls.push('refreshSelectionChromeFast');
      return false;
    },
    renderInspector: () => {
      syncCalls.push('renderInspector');
    },
    renderCanvas: (_force, options = {}) => {
      syncCanvasCalls.push(options);
    },
    layerTreeLocalId: (id) => `local-${id}`,
    seedExpanded: (pageId) => {
      syncCalls.push(`seedExpanded:${pageId}`);
      state.pageId = pageId;
    },
    selectionController: {
      commit: (next) => {
        commitCalls.push(next);
        return createSelectionController(state).commit(next);
      },
    },
    clearEditorSelectionCommand: () => 'clearEditorSelectionCommand',
    syncCanvasApplicationAccessibility: () => {
      syncCalls.push('syncCanvasApplicationAccessibility');
    },
    ...overrides,
  });

  return {
    state,
    layerTree,
    localObjectById,
    commitCalls,
    expansionCalls,
    syncCalls,
    syncCanvasCalls,
    selectedLocalObjectIds: utils.selectedLocalObjectIds,
    selectedLocalObjectIdSet: utils.selectedLocalObjectIdSet,
    captureInspectorSelectionState: utils.captureInspectorSelectionState,
    inspectorSelectionStateChanged: utils.inspectorSelectionStateChanged,
    syncSelectionSurfaces: utils.syncSelectionSurfaces,
    focusLocalObjectSelection: utils.focusLocalObjectSelection,
    selectedMixedSceneEntries: utils.selectedMixedSceneEntries,
    selectedMixedSceneEntriesFast: utils.selectedMixedSceneEntriesFast,
    setMixedSceneCommandSelection: utils.setMixedSceneCommandSelection,
    toggleMixedSceneCommandSelection: utils.toggleMixedSceneCommandSelection,
    setLocalObjectCommandSelection: utils.setLocalObjectCommandSelection,
    toggleLocalObjectCommandSelection: utils.toggleLocalObjectCommandSelection,
  };
}

test('selected local object ids collapse duplicates, fallback ids, and active local', () => {
  const { state, selectedLocalObjectIds } = createUtils();
  state.activeLocalObjectId = 'local-1';
  const ids = selectedLocalObjectIds();

  assert.deepEqual(ids, ['local-1', 'local-2']);
});

test('selectedLocalObjectIdSet mirrors selectedLocalObjectIds', () => {
  const { selectedLocalObjectIdSet } = createUtils();
  const values = selectedLocalObjectIdSet();
  assert.ok(values.has('local-1'));
  assert.ok(values.has('local-2'));
});

test('selected mixed scene entries preserve owner order and locked Layers members', () => {
  const harness = createUtils({
    documentNodeSelectableForMove: () => false,
    localObjectSelectableForMove: () => false,
  });
  harness.state.selectedLayerTreeId = 'local-local-1';
  harness.state.selectedLayerTreeIds = ['doc-1', 'local-local-1'];

  assert.deepEqual(harness.selectedMixedSceneEntries().map((entry) => ({
    kind: entry.kind,
    treeId: entry.treeId,
    targetId: entry.targetId,
  })), [
    { kind: 'document', treeId: 'doc-1', targetId: 'doc-1' },
    { kind: 'local', treeId: 'local-local-1', targetId: 'local-1' },
  ]);
});

test('fast mixed selection resolves ordinary document and local ids without building the layer tree', () => {
  let layerTreeBuilds = 0;
  const harness = createUtils({
    buildLayerTreeForPage: () => {
      layerTreeBuilds += 1;
      return harness.layerTree;
    },
  });
  harness.state.selectedLayerTreeId = 'doc-1';
  harness.state.selectedLayerTreeIds = ['doc-1', 'local-local-1'];

  assert.deepEqual(harness.selectedMixedSceneEntriesFast().map((entry) => ({
    kind: entry.kind,
    treeId: entry.treeId,
    targetId: entry.targetId,
  })), [
    { kind: 'document', treeId: 'doc-1', targetId: 'doc-1' },
    { kind: 'local', treeId: 'local-local-1', targetId: 'local-1' },
  ]);
  assert.equal(layerTreeBuilds, 0);
});

test('fast mixed selection falls back to the expanded tree for virtual instance ids', () => {
  let layerTreeBuilds = 0;
  const virtualTree = {
    byId: new Map([
      ['virtual-instance-child', {
        layerSelectionKind: 'document',
        layerSelectionTargetId: 'doc-2',
      }],
    ]),
  };
  const harness = createUtils({
    buildLayerTreeForPage: () => {
      layerTreeBuilds += 1;
      return virtualTree;
    },
  });
  harness.state.selectedLayerTreeId = 'virtual-instance-child';
  harness.state.selectedLayerTreeIds = ['virtual-instance-child'];

  assert.deepEqual(harness.selectedMixedSceneEntriesFast(), [{
    kind: 'document',
    treeId: 'virtual-instance-child',
    targetId: 'doc-2',
    pageId: 'page',
  }]);
  assert.equal(layerTreeBuilds, 1);
});

test('captureInspectorSelectionState tracks active and selected ids', () => {
  const { state, captureInspectorSelectionState } = createUtils();
  state.activeLocalObjectId = 'local-1';
  state.selectedId = 'doc-1';
  state.selectedLayerTreeId = 'layer-a';
  state.selectedLayerTreeIds = ['layer-a', 'layer-b'];

  assert.deepEqual(captureInspectorSelectionState(), {
    activeLocalObjectId: 'local-1',
    selectedId: 'doc-1',
    selectedLayerTreeId: 'layer-a',
    selectedLayerTreeIds: 'layer-a\u001flayer-b',
  });
});

test('syncSelectionSurfaces triggers canvas and inspector updates', () => {
  const { syncSelectionSurfaces, syncCalls, syncCanvasCalls, state } = createUtils();
  syncSelectionSurfaces({ previousSelectionState: null, forceInspector: true });

  assert.ok(syncCalls.includes('renderQuickToolbar'));
  assert.ok(syncCalls.includes('renderInspector'));
  assert.ok(syncCalls.includes('syncCanvasApplicationAccessibility'));
  assert.ok(syncCanvasCalls.length > 0);
  assert.equal(state.sidebarTab, 'layers');
});

test('selection changes reset stale inspector scroll while same-selection renders preserve it', () => {
  const inspectorScroll = { scrollTop: 238 };
  const harness = createUtils({ el: { inspectorScroll } });

  harness.syncSelectionSurfaces({ previousSelectionState: null, forceInspector: true });
  assert.equal(inspectorScroll.scrollTop, 0);

  inspectorScroll.scrollTop = 117;
  const current = harness.captureInspectorSelectionState();
  harness.syncSelectionSurfaces({ previousSelectionState: current, forceInspector: true });
  assert.equal(inspectorScroll.scrollTop, 117);
});

test('syncSelectionSurfaces forwards mutation raster preservation options', () => {
  const { syncSelectionSurfaces, syncCanvasCalls } = createUtils();
  syncSelectionSurfaces({
    fullCanvas: true,
    canvasOptions: {
      preservePendingSceneDocumentRaster: false,
      preserveCurrentCanvasOnPendingRaster: true,
    },
  });

  assert.deepEqual(syncCanvasCalls, [{
    skipInspector: true,
    preserveSceneDocumentRaster: true,
    preservePendingSceneDocumentRaster: false,
    preserveCurrentCanvasOnPendingRaster: true,
  }]);
});

test('pending selection centers bypass the chrome-only fast path', () => {
  const syncCalls = [];
  const harness = createUtils({
    refreshSelectionChromeFast: () => {
      syncCalls.push('refreshSelectionChromeFast');
      return true;
    },
  });
  harness.state.pendingCenterNodeId = 'doc-1';

  harness.syncSelectionSurfaces({ previousSelectionState: null });

  assert.equal(harness.syncCanvasCalls.length, 1);
  assert.deepEqual(syncCalls, []);
});

test('selection-only chrome refresh keeps the painted canvas mounted', () => {
  const syncCalls = [];
  const harness = createUtils({
    refreshSelectionChromeFast: () => {
      syncCalls.push('refreshSelectionChromeFast');
      return true;
    },
  });

  harness.syncSelectionSurfaces({
    previousSelectionState: harness.captureInspectorSelectionState(),
    fullCanvas: false,
  });

  assert.deepEqual(syncCalls, ['refreshSelectionChromeFast']);
  assert.equal(harness.syncCanvasCalls.length, 0);
});

test('focus local object updates page, commits selection, and returns true', () => {
  const { focusLocalObjectSelection, commitCalls, expansionCalls, syncCanvasCalls, state, syncCalls } = createUtils();
  const ok = focusLocalObjectSelection('local-1', { scroll: true, render: true });

  assert.equal(ok, true);
  assert.equal(commitCalls.length, 1);
  assert.equal(commitCalls[0].targetKind, 'local');
  assert.equal(commitCalls[0].activeLocalObjectId, 'local-1');
  assert.equal(state.selectedId, null);
  assert.equal(state.activeLocalObjectId, 'local-1');
  assert.equal(state.selectedLayerTreeId, 'local-local-1');
  assert.deepEqual(state.selectedLayerTreeIds, ['local-local-1']);
  assert.equal(expansionCalls.length, 1);
  assert.equal(expansionCalls[0].layerId, 'local-local-1');
  assert.ok(syncCalls.includes('renderQuickToolbar'));
  assert.ok(syncCanvasCalls.length > 0);
  assert.equal(state.pageId, 'page');
});

test('focus local object reveals its Layers row by default', () => {
  const { focusLocalObjectSelection, commitCalls } = createUtils();
  assert.equal(focusLocalObjectSelection('local-1', { render: false }), true);
  assert.equal(commitCalls[0].pendingScrollNodeId, 'local-local-1');
});

test('focus local object rebuilds only the Layers tree when an expanded selected row is not mounted', () => {
  const harness = createUtils({
    el: {
      sidebarPanel: {
        querySelector: () => null,
      },
    },
  });

  assert.equal(harness.focusLocalObjectSelection('local-1', {
    render: false,
    scroll: false,
  }), true);
  assert.ok(harness.syncCalls.includes('renderSidebarPanel'));
  assert.equal(harness.syncCanvasCalls.length, 0);
});

test('focus local object patches selection when its Layers row is already mounted', () => {
  const harness = createUtils({
    el: {
      sidebarPanel: {
        querySelector: () => ({}),
      },
    },
  });

  assert.equal(harness.focusLocalObjectSelection('local-1', { render: false }), true);
  assert.ok(harness.syncCalls.includes('updateLayerSelectionDom'));
  assert.ok(!harness.syncCalls.includes('renderSidebarPanel'));
});

test('single-owner selection publishes Text memory candidates without choosing from multi-selection', () => {
  const remembered = [];
  const harness = createUtils({
    rememberSingleTextSelection: (entry) => remembered.push(entry),
    localObjectSelectableForMove: () => true,
  });

  assert.equal(harness.focusLocalObjectSelection('local-1', { render: false }), true);
  assert.deepEqual(remembered, [{ kind: 'local', targetId: 'local-1' }]);

  assert.equal(harness.setMixedSceneCommandSelection(['doc-1'], { render: false }), true);
  assert.deepEqual(remembered.at(-1), {
    kind: 'document',
    treeId: 'doc-1',
    targetId: 'doc-1',
    pageId: 'page',
  });

  assert.equal(harness.setMixedSceneCommandSelection(['doc-1', 'local-local-1'], { render: false }), true);
  assert.equal(remembered.length, 2);
});

test('mixed hierarchy finalization can stage selection without publishing partial surfaces', () => {
  const harness = createUtils();

  assert.equal(harness.setMixedSceneCommandSelection(['doc-1'], {
    render: false,
    syncSurfaces: false,
  }), true);
  assert.equal(harness.state.selectedId, 'doc-1');
  assert.deepEqual(harness.state.selectedLayerTreeIds, ['doc-1']);
  assert.ok(harness.expansionCalls.some((entry) => entry.nodeId === 'doc-1'));
  assert.equal(harness.syncCanvasCalls.length, 0);
  assert.ok(!harness.syncCalls.includes('updateLayerSelectionDom'));
  assert.ok(!harness.syncCalls.includes('renderSidebarPanel'));
  assert.ok(!harness.syncCalls.includes('renderInspector'));
  assert.ok(!harness.syncCalls.includes('renderQuickToolbar'));
  assert.ok(!harness.syncCalls.includes('refreshSelectionChromeFast'));
});

test('multi-local selection reveals every selected layer trail', () => {
  const localObjectById = new Map([
    ['local-1', { id: 'local-1', pageId: 'page', kind: 'frame' }],
    ['local-2', { id: 'local-2', pageId: 'page', kind: 'rectangle' }],
  ]);
  const expansionCalls = [];
  const harness = createUtils({
    localObjectForId: (id) => localObjectById.get(id) || null,
    localObjectLookupForPage: () => new Map(localObjectById),
    localObjectSelectableForMove: (object) => !!object,
    expandLayerSelectionTrail: (tree, layerId) => expansionCalls.push({ tree, layerId }),
  });

  assert.equal(harness.setLocalObjectCommandSelection(['local-1', 'local-2'], { render: false }), true);
  assert.deepEqual(harness.state.selectedLayerTreeIds, ['local-local-1', 'local-local-2']);
  assert.deepEqual(expansionCalls.map((entry) => entry.layerId), ['local-local-1', 'local-local-2']);
});

test('scoped peer selection reveals only its initiating branch', () => {
  const harness = createUtils();
  assert.equal(harness.setMixedSceneCommandSelection(['doc-2', 'doc-1'], {
    primaryTreeId: 'doc-2',
    preservePrimary: false,
    revealSelection: 'primary',
    render: false,
  }), true);
  assert.deepEqual(harness.state.selectedLayerTreeIds, ['doc-2', 'doc-1']);
  assert.deepEqual(
    harness.expansionCalls.map((entry) => entry.nodeId || entry.layerId),
    ['doc-2', 'doc-2'],
  );
});

test('set local command selection normalizes IDs and skips non-selectable objects', () => {
  const {
    setLocalObjectCommandSelection,
    commitCalls,
    state,
  } = createUtils();

  const ok = setLocalObjectCommandSelection(['local-1', 'local-2', 'local-1']);

  assert.equal(ok, true);
  assert.equal(commitCalls.length, 1);
  assert.equal(commitCalls[0].selectedLayerTreeIds.join(','), 'local-local-1');
  assert.equal(state.activeLocalObjectId, 'local-1');
});

test('toggle selection can clear all and fallback to clearEditorSelectionCommand', () => {
  const {
    toggleLocalObjectCommandSelection,
    state,
  } = createUtils({
    clearEditorSelectionCommand: () => ({
      ok: false,
      clear: true,
    }),
  });
  state.selectedLayerTreeId = 'local-local-1';
  state.selectedLayerTreeIds = ['local-local-1'];

  const result = toggleLocalObjectCommandSelection(['local-1']);
  assert.deepEqual(result, {
    ok: false,
    clear: true,
  });
});

test('local modifier toggle preserves imported selections and makes the clicked local primary', () => {
  const harness = createUtils({
    localObjectSelectableForMove: () => true,
  });
  harness.state.selectedId = 'doc-1';
  harness.state.selectedLayerTreeId = 'doc-1';
  harness.state.selectedLayerTreeIds = ['doc-1', 'local-local-1'];

  assert.equal(harness.toggleLocalObjectCommandSelection(['local-2'], { render: false }), true);
  assert.deepEqual(harness.state.selectedLayerTreeIds, [
    'doc-1',
    'local-local-1',
    'local-local-2',
  ]);
  assert.equal(harness.state.activeLocalObjectId, 'local-2');
  assert.equal(harness.state.selectedId, null);
});

test('document modifier toggle preserves locals and makes the clicked document primary', () => {
  const harness = createUtils({
    localObjectSelectableForMove: () => true,
  });
  harness.state.activeLocalObjectId = 'local-1';
  harness.state.selectedLayerTreeId = 'local-local-1';
  harness.state.selectedLayerTreeIds = ['doc-1', 'local-local-1'];

  assert.equal(harness.toggleMixedSceneCommandSelection(['doc-2'], { render: false }), true);
  assert.deepEqual(harness.state.selectedLayerTreeIds, [
    'doc-1',
    'local-local-1',
    'doc-2',
  ]);
  assert.equal(harness.state.selectedId, 'doc-2');
  assert.equal(harness.state.activeLocalObjectId, null);
});

test('toggling off the mixed primary selects a valid remaining owner', () => {
  const harness = createUtils({
    localObjectSelectableForMove: () => true,
  });
  harness.state.activeLocalObjectId = 'local-1';
  harness.state.selectedLayerTreeId = 'local-local-1';
  harness.state.selectedLayerTreeIds = ['doc-1', 'local-local-1'];

  assert.equal(harness.toggleLocalObjectCommandSelection(['local-1'], { render: false }), true);
  assert.deepEqual(harness.state.selectedLayerTreeIds, ['doc-1']);
  assert.equal(harness.state.selectedId, 'doc-1');
  assert.equal(harness.state.activeLocalObjectId, null);
});

test('Layers selection can retain locked owners without weakening canvas eligibility', () => {
  const harness = createUtils({
    documentNodeSelectableForMove: () => false,
    localObjectSelectableForMove: () => false,
  });

  assert.equal(harness.setMixedSceneCommandSelection([
    'doc-1',
    'local-local-1',
  ], {
    allowNonMovable: true,
    primaryTreeId: 'local-local-1',
    layerKeyboardNavigationActive: true,
    render: false,
  }), true);
  assert.deepEqual(harness.state.selectedLayerTreeIds, ['doc-1', 'local-local-1']);
  assert.equal(harness.state.activeLocalObjectId, 'local-1');
  assert.equal(harness.state.layerKeyboardNavigationActive, true);

  assert.equal(harness.toggleMixedSceneCommandSelection(['doc-2'], { render: false }), false);
  assert.deepEqual(harness.state.selectedLayerTreeIds, ['doc-1', 'local-local-1']);
});
