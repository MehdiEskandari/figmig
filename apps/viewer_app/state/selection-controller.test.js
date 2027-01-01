import assert from 'node:assert/strict';
import test from 'node:test';

import { createSelectionController } from './selection-controller.js';

function initialState(overrides = {}) {
  return {
    pageId: 'page:1',
    selectedId: 'doc:old',
    activeLocalObjectId: null,
    selectedLayerTreeId: 'doc:old',
    selectedLayerTreeIds: ['doc:old'],
    layerSelectionAnchorId: 'doc:old',
    layerKeyboardNavigationActive: true,
    pendingScrollNodeId: 'doc:old',
    pendingCenterNodeId: 'doc:old',
    hoveredId: 'doc:hovered',
    activeCommentId: 'comment:1',
    selectionHitCycle: { index: 2 },
    vectorEditNodeId: 'vector:1',
    selectedVectorPointIndices: [1, 2],
    viewport: { scale: 2, panX: 40, panY: 80 },
    renderVersion: 9,
    ...overrides,
  };
}

test('document commit replaces correlated selection and leaves other state alone', () => {
  const state = initialState({ activeLocalObjectId: 'local:old' });
  const preserved = {
    selectionHitCycle: state.selectionHitCycle,
    vectorEditNodeId: state.vectorEditNodeId,
    selectedVectorPointIndices: state.selectedVectorPointIndices,
    viewport: state.viewport,
    renderVersion: state.renderVersion,
    pageId: state.pageId,
  };
  const controller = createSelectionController(state);
  const result = controller.commit({
    targetKind: 'doc',
    selectedId: 'doc:new',
    selectedLayerTreeId: 'tree:new',
    selectedLayerTreeIds: ['tree:secondary', 'tree:new', 'tree:secondary'],
    layerSelectionAnchorId: 'tree:secondary',
    pendingScrollNodeId: 'tree:new',
    pendingCenterNodeId: 'doc:new',
  });

  assert.equal(result.changed, true);
  assert.deepEqual(result.after, {
    targetKind: 'doc',
    selectedId: 'doc:new',
    activeLocalObjectId: null,
    selectedLayerTreeId: 'tree:new',
    selectedLayerTreeIds: ['tree:secondary', 'tree:new'],
    layerSelectionAnchorId: 'tree:secondary',
    layerKeyboardNavigationActive: false,
    pendingScrollNodeId: 'tree:new',
    pendingCenterNodeId: 'doc:new',
    hoveredId: null,
    activeCommentId: null,
  });
  assert.equal(state.selectionHitCycle, preserved.selectionHitCycle);
  assert.equal(state.vectorEditNodeId, preserved.vectorEditNodeId);
  assert.equal(state.selectedVectorPointIndices, preserved.selectedVectorPointIndices);
  assert.equal(state.viewport, preserved.viewport);
  assert.equal(state.renderVersion, preserved.renderVersion);
  assert.equal(state.pageId, preserved.pageId);
});

test('canvas and layer-row document selection converge on one controller snapshot', () => {
  const canvasState = initialState();
  const layerState = initialState();

  const canvasResult = createSelectionController(canvasState).commit({
    targetKind: 'doc',
    selectedId: 'doc:deep',
    pendingScrollNodeId: 'doc:deep',
  });
  const layerResult = createSelectionController(layerState).commit({
    targetKind: 'doc',
    selectedId: 'doc:deep',
    selectedLayerTreeId: 'doc:deep',
    selectedLayerTreeIds: ['doc:deep'],
    layerSelectionAnchorId: 'doc:deep',
    pendingScrollNodeId: 'doc:deep',
  });

  assert.deepEqual(canvasResult.after, layerResult.after);
  assert.equal(canvasResult.after.selectedId, 'doc:deep');
  assert.equal(canvasResult.after.selectedLayerTreeId, 'doc:deep');
  assert.deepEqual(canvasResult.after.selectedLayerTreeIds, ['doc:deep']);
  assert.equal(canvasResult.after.activeLocalObjectId, null);
});

test('changed canvas and Layers selections publish through the same post-commit hook', () => {
  const state = initialState();
  const commits = [];
  const controller = createSelectionController(state, {
    onCommit: (result) => commits.push(result),
  });

  const changed = controller.commit({ targetKind: 'doc', selectedId: 'doc:next' });
  const unchanged = controller.commit({ targetKind: 'doc', selectedId: 'doc:next' });

  assert.equal(changed.changed, true);
  assert.equal(unchanged.changed, false);
  assert.equal(commits.length, 1);
  assert.equal(commits[0].after.selectedId, 'doc:next');
  assert.equal(commits[0].after.selectedLayerTreeId, 'doc:next');
});

test('local commit enforces document/local exclusivity and copies layer arrays', () => {
  const state = initialState();
  const layerIds = ['local-tree:2', 'local-tree:1'];
  const controller = createSelectionController(state);
  const before = controller.snapshot();

  const result = controller.commit({
    targetKind: 'local',
    activeLocalObjectId: 'local:1',
    selectedLayerTreeId: 'local-tree:1',
    selectedLayerTreeIds: layerIds,
    layerKeyboardNavigationActive: true,
  });
  layerIds.push('local-tree:later');

  assert.equal(state.selectedId, null);
  assert.equal(state.activeLocalObjectId, 'local:1');
  assert.deepEqual(state.selectedLayerTreeIds, ['local-tree:2', 'local-tree:1']);
  assert.equal(state.layerSelectionAnchorId, 'local-tree:1');
  assert.equal(state.layerKeyboardNavigationActive, true);
  assert.equal(state.pendingScrollNodeId, null);
  assert.equal(state.pendingCenterNodeId, null);
  assert.equal(controller.changed(before), true);
  assert.deepEqual(result.before.selectedLayerTreeIds, ['doc:old']);
});

test('page commit selects the current page and clears layer selection state', () => {
  const state = initialState({ activeLocalObjectId: 'local:1' });
  const controller = createSelectionController(state);

  const result = controller.commit({
    targetKind: 'page',
    selectedLayerTreeId: 'ignored',
    selectedLayerTreeIds: ['ignored'],
    layerKeyboardNavigationActive: true,
    pendingScrollNodeId: 'ignored',
    pendingCenterNodeId: 'ignored',
  });

  assert.deepEqual(result.after, {
    targetKind: 'page',
    selectedId: 'page:1',
    activeLocalObjectId: null,
    selectedLayerTreeId: null,
    selectedLayerTreeIds: [],
    layerSelectionAnchorId: null,
    layerKeyboardNavigationActive: false,
    pendingScrollNodeId: null,
    pendingCenterNodeId: null,
    hoveredId: null,
    activeCommentId: null,
  });
});

test('snapshots are detached and changed compares every owned field', () => {
  const state = initialState();
  const controller = createSelectionController(state);
  const snapshot = controller.snapshot();

  state.selectedLayerTreeIds.push('doc:another');
  assert.deepEqual(snapshot.selectedLayerTreeIds, ['doc:old']);
  assert.equal(controller.changed(snapshot), true);

  const current = controller.snapshot();
  state.viewport.scale = 3;
  assert.equal(controller.changed(current), false);
  state.pendingScrollNodeId = 'doc:another';
  assert.equal(controller.changed(current), true);
});

test('commit rejects invalid or incomplete targets without mutating state', () => {
  const state = initialState();
  const controller = createSelectionController(state);
  const before = structuredClone(state);

  assert.throws(() => controller.commit({ targetKind: 'doc' }), /requires selectedId/);
  assert.throws(() => controller.commit({ targetKind: 'local' }), /requires activeLocalObjectId/);
  assert.throws(() => controller.commit({ targetKind: 'comment' }), /unsupported selection target kind/);
  assert.deepEqual(state, before);
});

test('beforeCommit cancels the outgoing target before any correlated identity is written', () => {
  const state = initialState(), calls = [];
  const controller = createSelectionController(state, {
    beforeCommit(result) {
      calls.push('before');
      assert.equal(state.selectedId, 'doc:old');
      assert.deepEqual(state.selectedLayerTreeIds, ['doc:old']);
      assert.equal(result.before.selectedId, 'doc:old');
      assert.equal(result.after.selectedId, 'doc:new');
      assert.ok(Object.isFrozen(result.after.selectedLayerTreeIds));
    },
    onCommit() { calls.push('after'); assert.equal(state.selectedId, 'doc:new'); },
  });
  assert.equal(controller.commit({ targetKind: 'doc', selectedId: 'doc:new' }).changed, true);
  assert.deepEqual(calls, ['before', 'after']);
});

test('focus, hover and scroll-only selection updates preserve an active target interaction', () => {
  const state = initialState(); let cancellations = 0;
  const controller = createSelectionController(state, { beforeCommit() { cancellations++; } });
  assert.equal(controller.commit({ targetKind: 'doc', selectedId: 'doc:old', layerKeyboardNavigationActive: false }).changed, true);
  assert.equal(cancellations, 0);
  controller.commit({ targetKind: 'doc', selectedId: 'doc:old', selectedLayerTreeIds: ['doc:old', 'doc:peer'] });
  assert.equal(cancellations, 1, 'A changed multi-selection footprint cancels even with the same primary');
  controller.commit({ targetKind: 'local', activeLocalObjectId: 'local:1' });
  controller.commit({ targetKind: 'page' });
  assert.equal(cancellations, 3);
});

test('a rejected or failed pre-commit preserves selection and cannot issue post-commit publication', () => {
  for (const failure of [false, new Error('rollback failed')]) {
    const state = initialState(), before = structuredClone(state);
    const controller = createSelectionController(state, {
      beforeCommit() { if (failure instanceof Error) throw failure; return failure; },
      onCommit() { throw Error('A cancelled selection cannot publish'); },
    });
    if (failure instanceof Error) assert.throws(() => controller.commit({ targetKind: 'doc', selectedId: 'doc:new' }), /rollback failed/);
    else assert.equal(controller.commit({ targetKind: 'doc', selectedId: 'doc:new' }).cancelled, true);
    assert.deepEqual(state, before);
  }
});

test('pre-commit reentry cannot recurse, change selection mid-cancellation or resume an obsolete request', () => {
  const state = initialState(); let calls = 0, controller;
  controller = createSelectionController(state, {
    beforeCommit() {
      calls++;
      assert.equal(controller.commit({ targetKind: 'doc', selectedId: 'doc:newer' }).cancelled, true);
      assert.equal(state.selectedId, 'doc:old');
    },
  });
  assert.equal(controller.commit({ targetKind: 'doc', selectedId: 'doc:new' }).cancelled, true);
  assert.equal(calls, 1); assert.equal(state.selectedId, 'doc:old');
});

test('a synchronous native page or target replacement during cancellation fences the outgoing assignment', () => {
  for (const replace of [state => { state.pageId = 'page:replacement'; }, state => { state.selectedId = 'doc:replacement'; }]) {
    const state = initialState();
    const controller = createSelectionController(state, { beforeCommit() { replace(state); } });
    assert.equal(controller.commit({ targetKind: 'doc', selectedId: 'doc:new' }).cancelled, true);
    assert.notEqual(state.selectedId, 'doc:new');
  }
});

test('post-commit publication can request another selection after cancellation has fully returned', () => {
  const state = initialState(); let controller;
  controller = createSelectionController(state, {
    beforeCommit() {},
    onCommit({ after }) { if (after.selectedId === 'doc:new') controller.commit({ targetKind: 'doc', selectedId: 'doc:newer' }); },
  });
  controller.commit({ targetKind: 'doc', selectedId: 'doc:new' });
  assert.equal(state.selectedId, 'doc:newer');
});
