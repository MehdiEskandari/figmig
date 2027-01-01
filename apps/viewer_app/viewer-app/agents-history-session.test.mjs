import { inspectorSessionHarnessSource } from './inspector-session-test-support.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createAgentsHistorySession } from './agents-history-session.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const clone = value => JSON.parse(JSON.stringify(value));
function between(start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, `Native contract boundary: ${start}`);
  return source.slice(a, b);
}

function harness(limit = 100) {
  let version = 0;
  const records = new Map([['frame', { id: 'frame', type: 'FRAME', name: 'Original' }]]);
  const state = { selectedId: 'frame', pageId: 'page', selectedLayerTreeIds: ['frame'] };
  const history = { undo: [], redo: [], applying: false, suppressRecordDepth: 0 };
  const selectedNode = () => records.get(state.selectedId);
  const compact = between('    function documentNodeChangesHistorySnapshot(', '    function effectStyleSelectionHistorySnapshot(');
  const push = between('    function pushDocumentNodeChangesHistorySnapshot(', '    function refreshDocumentTextEditorHistorySnapshot(');
  const navigation = between('    function undoLocalHistory()', '    function restoreDocumentVectorEditContextBeforeUndo()');
  const commit = between('    function commitSelectedNodeMutation(', '    function layoutGuideEntriesForNodeWithWorldRect(');
  const apply = between('    function applyAgentsInstantActions(', '    function settleAgentsRenderedDesign()');
  const full = label => ({ label, nodes: clone([...records.values()]), pageId: state.pageId, selectedId: state.selectedId });
  const positionEvents = [];
  const deps = {
    positionEvents,
    state, localHistory: history, CONST: { LOCAL_HISTORY_LIMIT: limit }, cloneNodeRecord: clone, cloneHistoryValue: clone,
    documentRecordsEquivalent: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    createLocalHistorySnapshot: full,
    restoreLocalHistorySnapshot(snapshot) {
      if (snapshot.kind === 'document-node-changes') {
        for (const change of snapshot.changes) records.set(change.nodeId, clone(change[snapshot.applyRecords]));
      } else { records.clear(); for (const node of snapshot.nodes) records.set(node.id, clone(node)); }
      version++; return true;
    },
    viewerSessionAllowsMutation: () => true, selectedInspectorSelectionModel: () => ({ isMulti: false }), selectedNode,
    documentNodeSelectableForMove: () => true, rememberTextToolTypography() {}, persistLocalScene() {},
    agentsProfessionalOperationTypes: new Set(),
  };
  const positionGuards = between('    function cancelInspectorPositionBeforeTransition(', '    function getInspectorPositionContext(');
  const code = `let inspectorPositionInteractionId = 'pending-position', inspectorPositionWriting = 0, inspectorPositionTransitioning = false, inspectorPositionEpoch = 0;
    const inspectorPositionUi = {cancelInteractions(){ positionEvents.push('cancel-ui'); inspectorPositionInteractionId = ''; }};
    const inspectorPositionTransactions = {cancel(){ positionEvents.push('cancel-transaction'); }};
    ${positionGuards}\n${inspectorSessionHarnessSource({positionInteractionDeclared:true})}\n${compact}\n${push}\n${navigation}\n${commit}\n${apply}
    function updateSelectedNodeInteractive(mutator, _target, options) {
      if (inspectorPositionInteractionId) throw Error('Agents must retire Position before mutation');
      positionEvents.push('mutation');
      const before = selectedNode(), after = mutator(before);
      if (documentRecordsEquivalent(before, after)) return before;
      if (options.history !== false) pushDocumentNodeChangesHistorySnapshot(options.historyLabel, [{nodeId:before.id,before,after}]);
      onMutation(after); return after;
    }
    return {apply:applyAgentsInstantActions,undo:undoLocalHistory,redo:redoLocalHistory};`;
  const native = Function(...Object.keys(deps), 'onMutation', code)(...Object.values(deps), node => { records.set(node.id, node); version++; });
  const session = createAgentsHistorySession({ history, getMutationVersion: () => version, applyActions: native.apply, clone });
  const rename = (name, repair = false) => session([{ type: 'rename_selection', targetId: 'frame', value: name }], { selection: { id: 'frame' } }, { recordHistory: !repair });
  return { records, history, native, rename, name: () => selectedNode().name, full, positionEvents,
    peerEdit(name) { records.set('frame', { ...selectedNode(), name }); version++; },
  };
}

test('actual native compact history keeps original Undo and final repaired Redo across awaited boundaries', async () => {
  const h = harness(); h.rename('Initial'); await Promise.resolve(); h.rename('Repair one', true); await Promise.resolve(); h.rename('Final', true);
  assert.deepEqual(h.positionEvents.slice(0, 3), ['cancel-ui', 'cancel-transaction', 'mutation']);
  assert.equal(h.history.undo.length, 1);
  assert.equal(h.history.undo[0].changes[0].before.name, 'Original');
  assert.equal(h.history.undo[0].changes[0].after.name, 'Final');
  h.native.undo(); assert.equal(h.name(), 'Original'); h.native.redo(); assert.equal(h.name(), 'Final');
  h.native.undo(); assert.equal(h.name(), 'Original');
});

test('an interleaved user command stays separate from both prompt edits and keeps its own Undo/Redo ordering', () => {
  const h = harness(); h.rename('Initial');
  h.native.apply([{ type: 'rename_selection', targetId: 'frame', value: 'User edit' }], { selection: { id: 'frame' } });
  h.rename('Repair', true); assert.equal(h.history.undo.length, 3);
  for (const expected of ['User edit', 'Initial', 'Original']) { h.native.undo(); assert.equal(h.name(), expected); }
  for (const expected of ['Initial', 'User edit', 'Repair']) { h.native.redo(); assert.equal(h.name(), expected); }
});

test('peer writes and an Undo/Redo cursor round trip prevent joining an obsolete prompt baseline', () => {
  const peer = harness(); peer.rename('Initial'); peer.peerEdit('Peer edit'); peer.rename('Repair', true);
  assert.equal(peer.history.undo.length, 2); peer.native.undo(); assert.equal(peer.name(), 'Peer edit');
  const cursor = harness(); cursor.rename('Initial'); cursor.native.undo(); cursor.native.redo(); cursor.rename('Repair', true);
  assert.equal(cursor.history.undo.length, 2); cursor.native.undo(); assert.equal(cursor.name(), 'Initial');
});

test('history limit trimming does not detach the currently owned prompt entry', () => {
  const h = harness(3);
  for (const value of ['One', 'Two', 'Three']) h.native.apply([{ type: 'rename_selection', targetId: 'frame', value }], { selection: { id: 'frame' } });
  h.rename('Initial'); h.rename('Final', true);
  assert.equal(h.history.undo.at(-1).changes[0].before.name, 'Three');
  h.native.undo(); assert.equal(h.name(), 'Three'); h.native.redo(); assert.equal(h.name(), 'Final');
});

test('a structural repair promotes the compact baseline without cloning a full document for an ordinary rename', () => {
  const h = harness(); let invocation = 0;
  const session = createAgentsHistorySession({ history: h.history, getMutationVersion: () => invocation, clone,
    applyActions(actions, context, options) {
      invocation++;
      if (actions[0].type === 'rename_selection') return h.native.apply(actions, context, options);
      h.history.undo.push(h.full('professional agent design')); h.history.redo = [];
      h.records.set('created', { id: 'created', type: 'FRAME', name: 'New frame' });
      return { applied: 1, rejected: 0, error: '' };
    },
  });
  session([{ type: 'rename_selection', targetId: 'frame', value: 'Initial' }], { selection: { id: 'frame' } });
  assert.equal(h.history.undo[0].kind, 'document-node-changes');
  session([{ type: 'create_node' }], {}, { recordHistory: false });
  assert.equal(h.history.undo.length, 1); assert.equal(h.history.undo[0].nodes[0].name, 'Original');
  h.native.undo(); assert.equal(h.name(), 'Original'); assert.equal(h.records.has('created'), false);
  h.native.redo(); assert.equal(h.name(), 'Initial'); assert.equal(h.records.has('created'), true);
});
