import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { compactHistorySnapshot, lazyHistorySnapshot } from './history-reload-state.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { createInspectorSessionCoordinator } from './inspector-session-coordinator.js';
import { installInspectorPageHarness, installCanvasPrototypeFlowsHarness } from './inspector-session-test-support.mjs';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const copy = value => JSON.parse(JSON.stringify(value));
function implementation(name) {
  return viewerFunctionSource(source, name);
}

function harness({ presentation = true } = {}) {
  const node = { id: 'shape', pageId: 'page', fills: [{ type: 'SOLID', color: '#000000', opacity: 1 }], strokeWeight: 3 };
  const page = { id: 'page', name: 'Desktop', topLevelIds: ['shape'] };
  const state = { pageId: 'page', selectedId: 'shape', localObjects: [] };
  const inspectorSessions = createInspectorSessionCoordinator();
  const c = {
    prepareInspectorSessionMutation: options => inspectorSessions.beforeMutation(options),
    cancelInspectorSessionsBeforeTransition: () => inspectorSessions.beforeTransition(),
    state, pageById: new Map([['page', page]]), data: { pages: [page] },
    nodeById: new Map([['shape', node]]),
    // Any return to whole-document history fails before allocating a copy.
    nodes: { toJSON() { throw new Error('unrelated document nodes were cloned'); } },
    localHistory: { undo: [], redo: [], applying: false, suppressRecordDepth: 0 },
    CONST: { LOCAL_HISTORY_LIMIT: 50 }, Map, Set,
    cloneHistoryValue: copy, cloneNodeRecord: copy, clonePaint: copy,
    documentRecordsEquivalent: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    currentPage: () => c.pageById.get(state.pageId), selectedNode: () => c.nodeById.get(state.selectedId),
    selectedLocalInspectorTarget: () => null, selectedInspectorSelectionModel: () => ({ isMulti: false }),
    documentNodeSelectableForMove: () => true, readPaintCollection: (n, collection) => n[collection].map(copy),
    nodeWithDetachedPaintStyle: (n, collection, paints) => ({ ...n, [collection]: paints }),
    interactionId: 'drag-1',
    paintInspectorPresentationUpdate: () => presentation ? { interactionId: c.interactionId, phase: 'update' } : null,
    performance: { now: () => 1 }, paintMutationPreviewFallbackTimer: 0,
    window: { setTimeout: () => 1, clearTimeout() {}, FigmigEditorUI: { cancelInspectorFrameInteractions() {} } },
    paintAuxiliaryRecordVersions: new WeakMap(),
    endInspectorMutationPreview() {},
    syncSelectedNodeFast: (mutator, options) => {
      assert.equal(options.historySnapshotKind, '', 'paint owner must not double-record history');
      const next = mutator(c.selectedNode());
      c.nodeById.set(next.id, next);
      return next;
    },
    syncNodeRecord: (id, n) => c.nodeById.set(id, n), withLocalHistorySuppressed: fn => fn(),
    markPaintMutationDocumentDirty() {}, syncDesignPaintRowDom() {}, renderInteractivePaintPreviewLayer() {},
    renderDesignFlyouts() {}, schedulePaintMutationRefresh() {}, shouldSkipInspectorForCanvasRender: () => true,
    pageBackgroundMutationHistorySnapshot: null,
    currentPageStoredBackgroundColor: p => p.backgroundColor || 'rgba(255,255,255,1)',
    pageBackgroundSyntheticPaint: p => ({ color: p.backgroundColor || 'rgba(255,255,255,1)', opacity: 1, visible: p.backgroundVisible !== false }),
    rgbaParts: color => {
      const [r, g, b, a = 1] = color.match(/[\d.]+/g).map(Number);
      return { r, g, b, a };
    },
    rgbaFromParts: ({ r, g, b, a }) => `rgba(${r},${g},${b},${a})`,
    utils: { clamp: (n, a, b) => Math.min(b, Math.max(a, n)) },
    syncCanvasColorVariable: p => { c.canvasColor = p.backgroundColor; },
    mirrorPageMutationToRealtime: (id, p) => { c.mirroredPage = copy(p); },
    persistLocalScene() {}, renderInspector() {}, render() {}, initializeInspectorModules: () => null,
    switchToPage: id => { state.pageId = id; },
    clearPaintMutationRefresh() {}, closeFillHexAutocomplete() {},
    endPaintMutationPreview: () => { state.paintMutationPreview = null; },
    restoreDocumentNodeChangesHistorySnapshot: snapshot => {
      for (const change of snapshot.changes) c.nodeById.set(change.nodeId, copy(change[snapshot.applyRecords]));
      return true;
    },
  };
  installInspectorPageHarness(c);
  installCanvasPrototypeFlowsHarness(c);
  vm.createContext(c);
  for (const name of [
    'colorPickerCollectionIsSupported',
    'createLocalHistorySnapshot', 'pushLocalHistorySnapshot',
    'documentNodeChangesHistorySnapshot', 'pushDocumentNodeChangesHistorySnapshot',
    'inverseDocumentNodeChangesHistorySnapshot', 'refreshInspectorDocumentHistorySnapshot',
    'beginPaintMutationPreview', 'updatePaintCollection', 'patchPaintAuxiliaryRecord',
    'createPageBackgroundHistorySnapshot', 'pushPageBackgroundHistorySnapshot',
    'restorePageBackgroundHistorySnapshot', 'restoreLocalHistorySnapshot',
    'undoLocalHistory', 'redoLocalHistory', 'localHistorySnapshotOwnsLocalScene',
  ]) vm.runInContext(implementation(name), c);
  const paint = (opacity, options = {}) => c.updatePaintCollection('fills', 0, p => ({ ...p, opacity }), {
    interactive: true, skipFlyoutRender: true, skipCanvasRefresh: true, ...options,
  });
  const background = (r, options = {}) => c.updatePaintCollection('pageBackground', 0,
    p => ({ ...p, color: `rgba(${r},0,0,1)` }), { skipFlyoutRender: true, ...options });
  return { c, state, page, paint, background };
}

for (const presentation of [true, false]) {
  test(`color drag keeps one bounded Undo and final Redo, presentation=${presentation}`, () => {
    const { c, paint } = harness({ presentation });
    for (let i = 1; i <= 80; i++) paint(1 - i / 100);
    assert.equal(c.localHistory.undo.length, 1);
    const snapshot = c.localHistory.undo[0];
    assert.equal(snapshot.kind, 'document-node-changes');
    assert.equal(snapshot.changes.length, 1);
    assert.equal(snapshot.changes[0].before.fills[0].opacity, 1);
    assert.equal(snapshot.changes[0].after.fills[0].opacity, 1 - 80 / 100);
    assert.ok(JSON.stringify(snapshot).length < 2000);
    const stored = compactHistorySnapshot(snapshot, () => { throw new Error('baseline should not be read'); });
    c.localHistory.undo[0] = lazyHistorySnapshot(stored);
    assert.equal(c.undoLocalHistory(), true);
    assert.equal(c.selectedNode().fills[0].opacity, 1);
    assert.equal(c.redoLocalHistory(), true);
    assert.equal(c.selectedNode().fills[0].opacity, 1 - 80 / 100);
    assert.equal(c.selectedNode().strokeWeight, 3);
  });
}

test('new picker gestures and interleaved history cannot mutate an earlier gesture entry', () => {
  const { c, paint } = harness();
  paint(0.8); paint(0.7);
  const first = copy(c.localHistory.undo[0]);
  c.interactionId = 'drag-2';
  paint(0.6); paint(0.5);
  assert.equal(c.localHistory.undo.length, 2);
  assert.deepEqual(copy(c.localHistory.undo[0]), first);
  assert.equal(c.localHistory.undo[1].changes[0].before.fills[0].opacity, 0.7);
  const second = copy(c.localHistory.undo[1]);
  c.localHistory.undo.push({ kind: 'unrelated' });
  paint(0.4);
  assert.equal(c.localHistory.undo.length, 4);
  assert.deepEqual(copy(c.localHistory.undo[1]), second);
});

test('no-op, unrecorded and suppressed paint writes do not allocate history', () => {
  const { c, paint } = harness();
  paint(1);
  paint(0.8, { history: false });
  c.localHistory.suppressRecordDepth = 1;
  paint(0.7);
  assert.equal(c.localHistory.undo.length, 0);
  c.localHistory.suppressRecordDepth = 0;
  paint(0.6);
  const saved = copy(c.localHistory.undo[0]);
  paint(0.5, { history: false });
  assert.deepEqual(copy(c.localHistory.undo[0]), saved);
});

test('Page color records only owned fields and survives Undo, Redo and history reload', () => {
  const { c, page, background } = harness();
  background(10); background(20); background(30);
  assert.equal(c.localHistory.undo.length, 1);
  const snapshot = c.localHistory.undo[0];
  assert.equal(snapshot.kind, 'page-background');
  assert.equal(c.localHistorySnapshotOwnsLocalScene(snapshot), true);
  assert.ok(JSON.stringify(snapshot).length < 250);
  assert.deepEqual(copy(snapshot.background), {});
  page.name = 'Incoming rename';
  page.topLevelIds.push('new-remote-node');
  c.localHistory.undo[0] = lazyHistorySnapshot(compactHistorySnapshot(snapshot));
  assert.equal(c.undoLocalHistory(), true);
  assert.equal(Object.hasOwn(page, 'backgroundColor'), false);
  assert.equal(Object.hasOwn(page, 'backgroundVisible'), false);
  assert.equal(page.name, 'Incoming rename');
  assert.deepEqual(page.topLevelIds, ['shape', 'new-remote-node']);
  assert.equal(c.redoLocalHistory(), true);
  assert.equal(page.backgroundColor, 'rgba(30,0,0,1)');
  assert.equal(c.mirroredPage.backgroundColor, page.backgroundColor);
  background(40);
  assert.equal(c.localHistory.undo.length, 2, 'edit after Redo starts fresh history');
});

test('Page history follows its page and preserves hidden background and alpha', () => {
  const { c, state, page, background } = harness();
  page.backgroundColor = 'rgba(1,2,3,0.4)';
  page.backgroundVisible = false;
  background(100);
  c.pageById.set('other', { id: 'other', backgroundColor: 'rgba(0,0,1,1)' });
  state.pageId = 'other';
  assert.equal(c.undoLocalHistory(), true);
  assert.equal(state.pageId, 'page');
  assert.equal(page.backgroundColor, 'rgba(1,2,3,0.4)');
  assert.equal(page.backgroundVisible, false);
  assert.equal(c.pageById.get('other').backgroundColor, 'rgba(0,0,1,1)');
  assert.equal(c.restorePageBackgroundHistorySnapshot({ pageId: 'missing', background: {} }), false);
});
