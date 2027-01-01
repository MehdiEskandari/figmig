import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createInspectorLayoutScalarWriter } from './inspector-layout-native-commands.js';
import { createInspectorLayoutRecordCommand } from './inspector-layout-record-command.js';
import { createInspectorRecordHistory } from './inspector-record-history.js';
import { nativeLayoutVariableMutators, previewNativeLayoutScalar } from './inspector-layout-native-test-support.mjs';
import { setAutoLayoutChildSizingMode } from './auto-layout-child-utils.js';

const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const source = name => viewerFunctionSource(viewerSource, name);
const native = (name, env) => Function('env', `with(env){return (${source(name)});}`)(env);
const clone = value => structuredClone(value);

// Real bounded native snapshots, with record installation observed after the
// history preflight. This does not substitute a geometry solver.
function historyHarness(record) {
  const records = new Map([[record.id, clone(record)]]), history = { undo: [], redo: [], applying: false, suppressRecordDepth: 0 };
  const env = { localHistory: history, nodeById: records, state: { pageId: 'page', selectedId: record.id },
    CONST: { LOCAL_HISTORY_LIMIT: 100 }, cloneNodeRecord: clone,
    documentRecordsEquivalent: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    prepareInspectorSessionMutation: () => true };
  for (const name of ['documentNodeChangesHistorySnapshot', 'pushDocumentNodeChangesHistorySnapshot', 'refreshInspectorDocumentHistorySnapshot'])
    env[name] = native(name, env);
  const owner = createInspectorRecordHistory({ history, pushDocument: env.pushDocumentNodeChangesHistorySnapshot,
    refreshDocument: env.refreshInspectorDocumentHistorySnapshot, clone,
    pushLocal: () => assert.fail('document constraint must not capture all local records'),
    pushFull: () => assert.fail('document constraint must not capture the whole scene') });
  const captured = { historyLabel: 'set constraint', originals: [{ owner: 'document', id: record.id, record: clone(record) }] };
  owner.capture(captured);
  const write = input => {
    const next = clone(input);
    assert.equal(owner.willWrite(captured, [{ owner: 'document', id: record.id,
      previousRecord: records.get(record.id), record: next }], {
      isCurrent: () => true, interactionId: 'constraint:1', source: 'inspector-layout-continuous', kind: 'layout',
    }), true);
    records.set(record.id, next);
  };
  return { records, history, write, owner, captured };
}

test('constraint and resizing inspector edits capture targeted document-node history', () => {
  const fastMutation = source('syncSelectedNodeFast');
  assert.match(fastMutation, /options\.historySnapshotKind === 'document-node-changes'[\s\S]*?pushDocumentNodeChangesHistorySnapshot\([\s\S]*?before: reusableHistoryBeforeById[\s\S]*?beforePrecloned:[\s\S]*?after: entry\.node/);
  assert.match(fastMutation, /changesAlreadyFiltered: true/);
  const interactiveMutation = source('updateSelectedNodeInteractive');
  assert.match(interactiveMutation, /captureDocumentNodeHistory[\s\S]*?historySnapshotKind: captureDocumentNodeHistory \? 'document-node-changes' : ''/);
  assert.match(interactiveMutation, /captureDocumentNodeHistory && state\.inspectorMutationPreview[\s\S]*?historyCaptured = true/);

  // The migrated Layout owner captures its complete closure before dispatch and
  // uses one scoped preflight for both numeric constraints and discrete sizing.
  assert.match(source('captureInspectorLayout'), /captureInspectorLayoutTargets\([\s\S]*originals: targets\.map[\s\S]*inspectorLayoutHistory\.capture\(captured\)/);
  assert.match(source('applyInspectorLayoutValue'), /lifecycle\.willWrite\(changes\)\s*&& inspectorLayoutHistory\.willWrite\(captured, changes, metadata\)/);
  assert.match(source('applyInspectorLayoutValue'), /captured\.command[\s\S]*commitSelectedNodeMutation\(captured\.mutation\.mutate[\s\S]*inspectorLayoutScalarWriter\(captured, value, metadata\)/);

  const original = { id: 'frame', pageId: 'page', type: 'FRAME', width: 200, height: 100,
    minWidth: 60, maxHeight: 400, fills: [{ type: 'SOLID', color: '#abcdef' }],
    variableBindings: [{ field: 'MIN_WIDTH', value: { aliasId: 'min' } }, { field: 'OPACITY', value: { aliasId: 'opacity' } }] };
  const h = historyHarness(original);
  for (const value of [100, 120]) {
    const preview = previewNativeLayoutScalar(h.records.get(original.id), 'minWidth', value);
    assert.equal(preview.options.history, false);
    assert.equal(preview.options.persist, false);
    assert.equal(preview.options.historyLabel, 'set minWidth');
    assert.equal(preview.options.directAutoLayoutReflow, true);
    h.write(preview.record);
  }
  assert.equal(h.history.undo.length, 1);
  const snapshot = h.history.undo[0], changed = h.records.get(original.id);
  assert.equal(snapshot.kind, 'document-node-changes');
  assert.equal(snapshot.changes.length, 1);
  assert.deepEqual(snapshot.changes[0].before, original);
  assert.deepEqual(snapshot.changes[0].after, changed);
  assert.equal(changed.minWidth, 120);
  assert.deepEqual(changed.variableBindings, [original.variableBindings[1]]);
  assert.deepEqual({ ...changed, minWidth: original.minWidth, variableBindings: original.variableBindings }, original);
  assert.notStrictEqual(snapshot.changes[0].after, changed, 'history owns complete detached records');

  const commands = createInspectorLayoutRecordCommand({ ...nativeLayoutVariableMutators(), autoSizeText: (_before, next) => next });
  const removal = commands({ kind: 'remove-constraint', property: 'minWidth' });
  const removed = clone(removal.mutate(original));
  assert.equal(Object.hasOwn(removed, 'minWidth'), false);
  assert.deepEqual(removed.variableBindings, [original.variableBindings[1]]);
  assert.equal(removal.options.directAutoLayoutReflow, true);
  const removeHistory = historyHarness(original);
  removeHistory.write(removed);
  assert.deepEqual(removeHistory.history.undo[0].changes[0], { nodeId: original.id, before: original, after: removed });

  const env = { setAutoLayoutChildSizingMode, inspectorAutoLayoutParentNode: () => ({ type: 'FRAME', layoutMode: 'HORIZONTAL' }) };
  env.normalizedLayoutSizingMode = native('normalizedLayoutSizingMode', env);
  const sizing = createInspectorLayoutRecordCommand({ sizing: native('setNodeLayoutSizing', env) })({ kind: 'sizing', axis: 'width', value: 'FILL' });
  const fill = sizing.mutate(original), resizeHistory = historyHarness(original);
  assert.equal(fill.layoutGrow, 1);
  resizeHistory.write(fill);
  assert.deepEqual(resizeHistory.history.undo[0].changes[0], { nodeId: original.id, before: original, after: fill });
});

test('interactive width and height edits resize one immutable constrained branch', () => {
  // Exercise the active dispatcher flags without manufacturing width geometry.
  // The actual constrained-branch owner remains the installed fast mutation.
  const node = { id: 'frame', type: 'FRAME', width: 100, height: 50 };
  for (const property of ['width', 'height']) {
    let received;
    const writer = createInspectorLayoutScalarWriter({
      readSelection: () => ({ node, selection: { isMulti: false, entries: [{ record: node }] } }),
      isLocalAutoHeightText: () => false, requiresReflow: () => true, directReflow: () => false,
      isPadding: () => false, format: String,
      commitSingle(_mutate, _field, options) { received = options; return true; },
    });
    const current = () => true;
    assert.equal(writer({ target: { kind: 'property', property } }, 250, { isCurrent: current }), true);
    assert.equal(received.resizeConstrainedChildren, true);
    assert.equal(received.fitGroupAncestors, true);
    assert.equal(received.reflowAutoLayout, true);
    assert.equal(received.history, false);
    assert.equal(received.persist, false);
    assert.equal(received.isCurrent, current);
  }
  assert.match(source('updateSelectedNodeInteractive'), /resizeConstrainedChildren: options\.resizeConstrainedChildren === true/);
  const fastMutation = source('syncSelectedNodeFast');
  assert.match(fastMutation, /branchSnapshotsForRootIds\(\[selected\.id\]\)/);
  assert.match(fastMutation, /childConstraintResizeEntries\(\s*selected,\s*draft,\s*branchSnapshots/);
});

test('direct Auto Layout numeric edits preserve reflow flags and compact native history', () => {
  for (const property of ['itemSpacing', 'paddingLeft', 'horizontal', 'gridColumnSpan']) {
    const original = { id: 'frame', pageId: 'page', type: 'FRAME', layoutMode: 'HORIZONTAL', width: 200, height: 80,
      itemSpacing: 10, paddingLeft: 8, paddingRight: 8, gridColumnSpan: 1, fills: [] };
    const { record, options } = previewNativeLayoutScalar(original, property, 20);
    assert.equal(options.directAutoLayoutReflow, true, property);
    assert.equal(options.reflowAutoLayout, true, property);
    assert.equal(options.historyLabel, 'change auto layout', property);
    assert.equal(options.history, false);
    assert.equal(options.persist, false);
    const h = historyHarness(original); h.write(record);
    assert.deepEqual(h.history.undo[0].changes, [{ nodeId: original.id, before: original, after: clone(record) }]);
    assert.equal(h.owner.rollback(h.captured), true);
    assert.deepEqual(h.history.undo, []);
  }
});
