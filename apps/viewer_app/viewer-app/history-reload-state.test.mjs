import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

import {
  expandHistorySnapshot,
  historyReloadStateForStorage,
  lazyHistorySnapshot,
  readHistoryReloadCursor,
  readHistoryReloadState,
} from './history-reload-state.js';

test('reload history follows the changed-node tracker instead of serializing runtime-wide hydration', () => {
  const expensiveDerived = Array.from({ length: 2000 }, (_, index) => ({
    id: `glyph-${index}`,
    path: 'M0 0L10 0L10 10L0 10Z',
  }));
  const baselineNodes = Array.from({ length: 120 }, (_, index) => ({
    id: `node-${index}`,
    type: index === 119 ? 'INSTANCE' : 'RECTANGLE',
    name: `Node ${index}`,
    ...(index === 119 ? { instanceDerived: expensiveDerived, instanceOverrides: [] } : {}),
  }));
  const snapshotNodes = baselineNodes.map((node) => ({
    ...node,
    runtimeHydratedStyle: { color: '#000000' },
  }));
  snapshotNodes[119] = {
    ...snapshotNodes[119],
    instanceOverrides: [{ path: [0], componentPropAssignments: [{ propId: 'label', value: 'Today' }] }],
  };
  const snapshot = {
    label: 'nested property',
    nodes: snapshotNodes,
    pages: [],
    persistedDocumentChangedNodeIds: ['node-119'],
  };

  const stored = historyReloadStateForStorage(
    { undo: [snapshot], redo: [] },
    { selectedId: 'node-119' },
    { nodes: baselineNodes, pages: [] },
  );
  const documentState = stored.undo[0].documentState;

  assert.equal(documentState.addedNodes.length, 0);
  assert.equal(documentState.removedNodeIds.length, 0);
  assert.equal(documentState.updatedNodes.length, 1);
  assert.equal(documentState.updatedNodes[0].id, 'node-119');
  assert.equal(Object.hasOwn(documentState.updatedNodes[0], 'instanceDerived'), false);
  assert.ok(JSON.stringify(stored).length < 2000);

  const restored = readHistoryReloadState(
    stored,
    { nodes: baselineNodes, pages: [] },
  );
  assert.deepEqual(
    restored.undo[0].nodes.find((node) => node.id === 'node-119').instanceOverrides,
    snapshotNodes[119].instanceOverrides,
  );
  assert.deepEqual(
    restored.undo[0].nodes.find((node) => node.id === 'node-119').instanceDerived,
    expensiveDerived,
  );
  assert.equal(
    Object.hasOwn(restored.undo[0].nodes.find((node) => node.id === 'node-0'), 'runtimeHydratedStyle'),
    false,
  );
  assert.equal(restored.undo[0].__figmigLazyHistoryRecord, true);
});

test('compacting tracked history never clones unchanged document payloads for metadata', () => {
  let payloadReads = 0;
  const unchanged = {
    id: 'large-unmodified-instance',
    instanceDerived: { toJSON() { payloadReads++; return { paths: ['large decoded payload'] }; } },
  };
  const snapshot = {
    label: 'selection', nodes: [unchanged], pages: [],
    persistedDocumentChangedNodeIds: [], selectedId: unchanged.id,
  };
  const stored = historyReloadStateForStorage(
    { undo: [snapshot], redo: [] }, null, { nodes: [unchanged], pages: [] },
  );
  assert.equal(payloadReads, 0, 'metadata extraction must exclude nodes before JSON cloning');
  assert.deepEqual(stored.undo[0].documentState, { addedNodes: [], updatedNodes: [], removedNodeIds: [] });
  assert.equal(stored.undo[0].metadata.selectedId, unchanged.id);
  assert.equal(Object.hasOwn(stored.undo[0].metadata, 'nodes'), false);
});

function storedMoveHistory(count = 8) {
  return {
    version: 1,
    undo: Array.from({ length: count }, (_, index) => ({
      storageKind: 'baseline-delta',
      metadata: { label: `move ${index}`, selectedId: 'a', persistedDocumentChangedNodeIds: ['a'] },
      documentState: { addedNodes: [], updatedNodes: [{ id: 'a', type: 'RECTANGLE', __figmigPersistedNodeDelta: 1, x: index + 1 }], removedNodeIds: [] },
      pageState: { order: [], changedPages: [], removedPageIds: [] },
    })),
    redo: [], current: { selectedId: 'a' },
  };
}

test('saving a restored undo stack keeps untouched snapshots compact', () => {
  let payloadReads = 0;
  const baseline = { nodes: [
    { id: 'a', type: 'RECTANGLE', x: 0 },
    { id: 'large', payload: { toJSON() { payloadReads++; return 'decoded geometry'; } } },
  ], pages: [] };
  const stored = storedMoveHistory();
  const restored = readHistoryReloadState(stored, baseline);
  for (let index = 0; index < 20; index++) {
    const saved = historyReloadStateForStorage(restored, restored.current, baseline);
    assert.deepEqual(saved, stored);
    // Storage must own its own records, not mutable aliases of the undo stack.
    saved.undo[0].metadata.label = 'mutated storage result';
  }
  assert.equal(payloadReads, 0, 'saving must not hydrate and retain a whole document per undo entry');
  assert.equal(restored.undo[0].label, 'move 0');
  assert.equal(restored.undo[0].nodes[0].x, 1, 'actual undo can still materialize the saved document');
  assert.equal(payloadReads, 1);
});

test('storage observes edits made after a lazy snapshot is materialized', () => {
  const baseline = { nodes: [{ id: 'a', type: 'RECTANGLE', x: 0 }], pages: [] };
  const restored = readHistoryReloadState(storedMoveHistory(1), baseline);
  restored.undo[0].nodes[0].x = 42;
  restored.undo[0].label = 'updated move';
  assert.equal(restored.undo[0].label, 'updated move');
  const saved = historyReloadStateForStorage(restored, restored.current, baseline);
  assert.equal(saved.undo[0].metadata.label, 'updated move');
  assert.equal(readHistoryReloadState(saved, baseline).undo[0].nodes[0].x, 42);
});

test('metadata checks and direct history saves do not open the document baseline', () => {
  let baselineReads = 0;
  const baseline = () => {
    baselineReads++;
    return { nodes: [{ id: 'a', type: 'RECTANGLE', x: 0 }], pages: [] };
  };
  const lazy = lazyHistorySnapshot(storedMoveHistory(1).undo[0], baseline);
  assert.equal(lazy.kind, undefined);
  assert.equal(lazy.restoreTextEditor, undefined);
  assert.equal(lazy.label, 'move 0');
  const direct = { kind: 'document-node-changes', changes: [{ id: 'a', before: { x: 0 }, after: { x: 1 } }] };
  const saved = historyReloadStateForStorage({ undo: [direct, lazy], redo: [] }, null, baseline);
  assert.deepEqual(saved.undo[0], { storageKind: 'direct', snapshot: direct });
  assert.equal(baselineReads, 0);
});

test('a mixed full snapshot stack shares one baseline resolution per save', () => {
  let baselineReads = 0;
  const baseline = () => {
    baselineReads++;
    return { nodes: [{ id: 'a', type: 'RECTANGLE', x: 0 }], pages: [] };
  };
  const snapshots = [1, 2, 3].map(x => ({
    nodes: [{ id: 'a', type: 'RECTANGLE', x }], pages: [], persistedDocumentChangedNodeIds: ['a'],
  }));
  const saved = historyReloadStateForStorage({ undo: snapshots.slice(0, 2), redo: snapshots.slice(2) }, null, baseline);
  assert.equal(baselineReads, 1);
  assert.equal(saved.undo.length, 2);
  assert.equal(saved.redo[0].documentState.updatedNodes[0].x, 3);
});

test('the viewer reload/save path resolves the baseline only when undo needs document records', () => {
  const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const start = source.indexOf('    function persistedLocalHistoryReloadState()');
  const end = source.indexOf('    function localHistoryLocalStateSignature(', start);
  assert.ok(start > 0 && end > start);
  let baselineReads = 0;
  const stored = storedMoveHistory();
  const context = {
    historyReloadStateForStorage, readHistoryReloadCursor, lazyHistorySnapshot,
    localHistory: { undo: [], redo: [] }, pendingLocalHistoryReloadSelection: null,
    CONST: { LOCAL_HISTORY_LIMIT: 100 },
    localHistoryReloadSelectionSnapshot: () => stored.current,
    localHistoryReloadBaseline: () => {
      baselineReads++;
      return { nodes: [{ id: 'a', type: 'RECTANGLE', x: 0 }], pages: [] };
    },
  };
  vm.createContext(context);
  vm.runInContext(source.slice(start, end), context);
  assert.equal(context.restorePersistedLocalHistoryReloadState(stored), true);
  assert.equal(baselineReads, 0);
  for (let index = 0; index < 10; index++) {
    assert.deepEqual(context.persistedLocalHistoryReloadState(), stored);
  }
  assert.equal(baselineReads, 0, 'ordinary persistence must not materialize the baseline or all undo entries');
  assert.equal(context.localHistory.undo[0].nodes[0].x, 1);
  assert.equal(baselineReads, 1);
});

test('legacy history snapshots without a changed-node tracker still diff the complete collection', () => {
  const baseline = [{ id: 'a', type: 'RECTANGLE', x: 0 }];
  const snapshot = { nodes: [{ id: 'a', type: 'RECTANGLE', x: 10 }], pages: [] };
  const stored = historyReloadStateForStorage(
    { undo: [snapshot], redo: [] },
    null,
    { nodes: baseline, pages: [] },
  );
  assert.equal(stored.undo[0].documentState.updatedNodes[0].x, 10);
  assert.equal(readHistoryReloadState(stored, { nodes: baseline, pages: [] }).undo[0].nodes[0].x, 10);
});

test('reload history exposes metadata without expanding the baseline collection', () => {
  const baseline = [{ id: 'a', type: 'RECTANGLE', x: 0 }];
  const stored = historyReloadStateForStorage(
    { undo: [{ label: 'move', createdAt: 42, nodes: [{ ...baseline[0], x: 10 }], pages: [] }], redo: [] },
    null,
    { nodes: baseline, pages: [] },
  );
  const restored = readHistoryReloadState(stored, { nodes: baseline, pages: [] });

  assert.equal(restored.undo[0].label, 'move');
  assert.equal(restored.undo[0].createdAt, 42);
  assert.deepEqual(
    restored.undo[0].__figmigMaterializeHistoryRecord(),
    expandHistorySnapshot(stored.undo[0], { nodes: baseline, pages: [] }),
  );
});
