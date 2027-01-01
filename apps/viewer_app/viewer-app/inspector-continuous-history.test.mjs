import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { createInspectorSessionCoordinator } from './inspector-session-coordinator.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const copy = value => JSON.parse(JSON.stringify(value));
function implementation(name) {
  return viewerFunctionSource(source, name);
}

function harness() {
  const records = [
    { id: 'frame', pageId: 'page', width: 520, height: 210, x: 0, y: 0 },
    { id: 'child', pageId: 'page', width: 10, height: 10, x: 500, y: 190 },
    { id: 'late', pageId: 'page', width: 20, height: 20, x: 0, y: 0 },
    { id: 'unrelated', pageId: 'page', width: 99, height: 99 },
  ];
  const state = { selectedId: 'frame', pageId: 'page', numericScrub: { active: true }, localObjects: [{ id: 'local', x: 0 }] };
  const inspectorSessions = createInspectorSessionCoordinator();
  const c = {
    window: {}, prepareInspectorSessionMutation: options => inspectorSessions.beforeMutation(options),
    state, nodes: records, nodeById: new Map(records.map(n => [n.id, n])), Map,
    localHistory: { undo: [], redo: [], applying: false, suppressRecordDepth: 0 },
    CONST: { LOCAL_HISTORY_LIMIT: 50 }, documentContentRevision: 1,
    cloneNodeRecord: copy, cloneHistoryValue: copy,
    documentRecordsEquivalent: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    currentPage: () => ({ id: 'page' }), selectedNode: () => c.nodeById.get('frame'),
    performance: { now: () => 1 }, performanceAuditBeaconEnabled: false,
    useDocumentTiles: false, sceneDocumentGpuReady: () => false,
    visibleRectForNode: n => n, normalizedRenderRect: n => n,
    captureLocalHistoryCursor: () => ({ undoLength: c.localHistory.undo.length, redo: c.localHistory.redo.slice() }),
    inspectorPipelineAudit: { previewBegins: 0 }, endInspectorMutationPreview: () => { state.inspectorMutationPreview = null; },
    viewerSessionAllowsMutation: () => true,
    immediateLocalPresentation: { guardInteraction: () => true },
    sceneNodeKey: (owner, id) => `${owner}:${id}`,
    nodeMutationNeedsComponentRefresh: () => false, incrementalDeriveNodeIsSafe: () => true,
    branchSnapshotsForRootIds: () => ({ branchSnapshots: new Map(c.nodeById) }),
    childConstraintResizeEntries: (before, after) => {
      const child = c.nodeById.get('child');
      const entries = [{ nodeId: 'child', node: { ...child, x: child.x + after.width - before.width, y: child.y + after.height - before.height } }];
      if (after.width > 600) entries.push({ nodeId: 'late', node: { ...c.nodeById.get('late'), x: after.width } });
      return entries;
    },
    applyMixedAutoLayoutEntries: entries => {
      for (const entry of entries) c.nodeById.set(entry.nodeId, entry.node);
      c.nodes = Array.from(c.nodeById.values());
    },
    clearDerivedNodeCaches: () => { c.documentContentRevision++; },
    sceneGraphView: null, pendingSoftDeriveNodeIds: null,
    immediatePresentationRecordTransition: (owner, targetId, previousRecord, record) => ({ owner, targetId, previousRecord, record }),
    publishImmediateDocumentPresentation() {},
    collectBranchNodeIds: () => ['frame', 'child'], setInspectorPositionBaseExclusionPreview() {},
    renderInteractiveInspectorPreviewLayer: () => true, syncInteractiveInspectorSourceVisibility() {},
    updateInspectorPreviewChrome() {},
    createLocalHistorySnapshot: label => ({ label, nodes: copy(c.nodes), localObjects: copy(state.localObjects) }),
    persistLocalScene: () => {
      c.persisted = copy({ nodes: Array.from(c.nodeById.values()), undo: c.localHistory.undo, redo: c.localHistory.redo });
    },
  };
  vm.createContext(c);
  for (const name of [
    'documentNodeChangesHistorySnapshot', 'inverseDocumentNodeChangesHistorySnapshot',
    'pushDocumentNodeChangesHistorySnapshot', 'refreshInspectorDocumentHistorySnapshot',
    'beginInspectorMutationPreview', 'syncSelectedNodeFast', 'updateSelectedNodeInteractive',
  ]) vm.runInContext(implementation(name), c);
  function change(property, value, extra = {}) {
    return c.updateSelectedNodeInteractive(n => ({ ...n, [property]: value }), null, {
      kind: 'position', interactive: true, scheduleRefresh: false,
      historySnapshotKind: 'document-node-changes', resizeConstrainedChildren: true,
      interactionId: 'scrub', phase: 'update', ...extra,
    });
  }
  return { c, state, change };
}

test('width/height gestures retain one original undo and the final redo for every affected node', () => {
  for (const [property, values] of [['width', [568, 820, 920]], ['height', [218, 250, 288]]]) {
    const { c, change } = harness();
    const initial = copy(Array.from(c.nodeById.values()));
    values.forEach(value => change(property, value));
    assert.equal(c.localHistory.undo.length, 1);
    const undo = c.localHistory.undo[0];
    const redo = c.inverseDocumentNodeChangesHistorySnapshot(undo, 'redo');
    assert.equal(redo.applyRecords, 'after');
    assert.equal(undo.changes.find(n => n.nodeId === 'frame').before[property], property === 'width' ? 520 : 210);
    assert.equal(redo.changes.find(n => n.nodeId === 'frame').after[property], values.at(-1));
    const settled = copy(Array.from(c.nodeById.values()));
    for (const change of undo.changes) c.nodeById.set(change.nodeId, copy(change.before));
    assert.deepEqual(copy(Array.from(c.nodeById.values())), initial);
    for (const change of redo.changes) c.nodeById.set(change.nodeId, copy(change.after));
    assert.deepEqual(copy(Array.from(c.nodeById.values())), settled);
    assert.ok(!undo.changes.some(n => n.nodeId === 'unrelated'));
    c.nodeById.get('frame')[property] = 1;
    assert.equal(redo.changes.find(n => n.nodeId === 'frame').after[property], values.at(-1), 'history owns cloned records');
  }
});

test('ordinary Inspector edits retain only changed records without opting into compact history', () => {
  for (const kind of ['position', 'appearance', 'effects', 'text']) {
    const { c, state, change } = harness();
    c.pushLocalHistorySnapshot = () => { throw new Error('an Inspector field cloned the whole document'); };
    c.updateInteractiveInspectorTextSource = () => {};
    const options = {
      kind, historySnapshotKind: undefined, resizeConstrainedChildren: false,
      textMutationPrepared: true,
    };
    change('opacity', 0.9, options);
    change('opacity', 0.7, options);
    assert.equal(c.localHistory.undo.length, 1);
    const snapshot = c.localHistory.undo[0];
    assert.equal(snapshot.kind, 'document-node-changes');
    assert.deepEqual(copy(snapshot.changes.map(entry => entry.nodeId)), ['frame']);
    assert.equal(snapshot.changes[0].before.opacity, undefined);
    assert.equal(snapshot.changes[0].after.opacity, 0.7);
    assert.equal(c.inverseDocumentNodeChangesHistorySnapshot(snapshot, 'redo').changes[0].after.opacity, 0.7);
    assert.equal(state.inspectorMutationPreview.documentHistorySnapshot, snapshot);
  }
});

test('a new gesture separates Undo even while the prior paint preview is still retained', () => {
  const { c, state, change } = harness();
  change('width', 568);
  change('width', 920);
  const prior = copy(c.localHistory.undo[0]);
  assert.equal(state.inspectorMutationPreview.interactionId, 'scrub');
  change('height', 250, { interactionId: 'next-scrub', phase: 'start' });
  change('height', 288, { interactionId: 'next-scrub' });
  assert.equal(c.localHistory.undo.length, 2);
  assert.deepEqual(copy(c.localHistory.undo[0]), prior);
  assert.equal(state.inspectorMutationPreview.interactionId, 'next-scrub');
  assert.equal(state.inspectorMutationPreview.originalSelectionNode.width, 920, 'Cancel belongs to the second gesture');
  assert.equal(state.inspectorMutationPreview.originalSelectionNode.height, 210);
  const second = c.localHistory.undo[1].changes.find(n => n.nodeId === 'frame');
  assert.equal(second.before.width, 920);
  assert.equal(second.before.height, 210);
  assert.equal(second.after.height, 288);
  const current = copy(c.localHistory.undo[1]);
  change('height', 310, { history: false, interactionId: 'next-scrub' });
  assert.deepEqual(copy(c.localHistory.undo[1]), current);
});

test('re-entering the same numeric field gets a new history and cancellation baseline', () => {
  const { c, state, change } = harness();
  change('width', 700, { interactionId: 'first' });
  change('width', 800, { interactionId: 'first' });
  const first = copy(c.localHistory.undo[0]);
  change('width', 900, { interactionId: 'second', phase: 'start' });
  change('width', 1000, { interactionId: 'second' });
  assert.equal(c.localHistory.undo.length, 2);
  assert.deepEqual(copy(c.localHistory.undo[0]), first);
  assert.equal(state.inspectorMutationPreview.originalSelectionNode.width, 800);
  assert.equal(state.inspectorMutationPreview.historyCursor.undoLength, 1);
  const undoSecond = c.localHistory.undo[1];
  for (const change of undoSecond.changes) c.nodeById.set(change.nodeId, copy(change.before));
  assert.equal(c.nodeById.get('frame').width, 800);
  for (const change of undoSecond.changes) c.nodeById.set(change.nodeId, copy(change.after));
  assert.equal(c.nodeById.get('frame').width, 1000);
});

test('cancelling the second gesture restores its constrained branch and retains the first Undo step', () => {
  const { c, change } = harness();
  c.designInlineFieldLiveCommitKind = () => 'position';
  c.groupAncestorFitEntriesForDraft = () => [];
  c.restoreLocalHistoryCursor = cursor => {
    c.localHistory.undo.length = cursor.undoLength;
    c.localHistory.redo = cursor.redo.slice();
  };
  vm.runInContext(implementation('finishNumericInspectorPresentationInteraction'), c);
  change('width', 700, { interactionId: 'width' });
  change('width', 920, { interactionId: 'width' });
  const committed = copy(Array.from(c.nodeById.values()));
  const firstHistory = copy(c.localHistory.undo[0]);
  change('height', 250, { interactionId: 'height', phase: 'start' });
  change('height', 288, { interactionId: 'height' });
  const activeSecond = copy(Array.from(c.nodeById.values()));
  assert.equal(c.finishNumericInspectorPresentationInteraction({ dataset: { designProperty: 'width' } }, 'width', 'cancel'), false);
  assert.deepEqual(copy(Array.from(c.nodeById.values())), activeSecond, 'a stale terminal cannot cancel a newer gesture');
  assert.equal(c.localHistory.undo.length, 2);
  assert.equal(c.finishNumericInspectorPresentationInteraction({ dataset: { designProperty: 'height' } }, 'height', 'cancel'), true);
  assert.deepEqual(copy(Array.from(c.nodeById.values())), committed);
  assert.deepEqual(copy(c.localHistory.undo), [firstHistory]);
  assert.deepEqual(c.persisted, { nodes: committed, undo: [firstHistory], redo: [] }, 'reload keeps the restored branch and cursor together');
});

test('history continuation cannot modify a non-current snapshot or run during restore/suppression', () => {
  for (const mode of ['intervening', 'applying', 'suppressed']) {
    const { c, state, change } = harness();
    change('width', 568);
    const owner = state.inspectorMutationPreview;
    const before = copy(owner.documentHistorySnapshot);
    if (mode === 'intervening') c.localHistory.undo.push({ kind: 'other' });
    if (mode === 'applying') c.localHistory.applying = true;
    if (mode === 'suppressed') c.localHistory.suppressRecordDepth = 1;
    assert.equal(c.refreshInspectorDocumentHistorySnapshot(owner, [{ nodeId: 'frame', node: { ...c.nodeById.get('frame'), width: 920 } }]), false);
    assert.deepEqual(copy(owner.documentHistorySnapshot), before);
  }
});

test('a reflow that later reaches local objects upgrades before applying them and preserves the initial document', () => {
  const { c, state, change } = harness();
  const initial = copy(c.nodes);
  change('width', 568);
  change('width', 920);
  assert.equal(c.refreshInspectorDocumentHistorySnapshot(state.inspectorMutationPreview, [], true), true);
  assert.equal(c.localHistory.undo.length, 1);
  assert.deepEqual(copy(c.localHistory.undo[0].nodes), initial);
  assert.deepEqual(copy(c.localHistory.undo[0].localObjects), [{ id: 'local', x: 0 }]);
  assert.equal(state.inspectorMutationPreview.documentHistorySnapshot, null);
});
