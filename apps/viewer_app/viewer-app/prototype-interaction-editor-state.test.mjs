import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as nativeEditorState from './prototype-interaction-editor-state.js';
import { createInitialState } from '../state/create-state.js';

const { closePrototypeInteractionEditorStateFromControl, provisionalPrototypeInteractionShouldRollback,
  reconcilePrototypeInteractionStateAfterHistory } = nativeEditorState;
const videoFixture = JSON.parse(fs.readFileSync(new URL('./prototype-interaction-editor-shift.fixture.json', import.meta.url), 'utf8'));

for (const [name, connection] of [
  ['forward', { nodeId: '451:2372', destinationId: '451:2394' }],
  ['reverse', { nodeId: '451:2394', destinationId: '451:2372' }],
]) {
  test(`click-X closes the ${name} connection editor into ordinary node selection`, () => {
    const selected = { nodeId: connection.nodeId }, unknown = { exact: true };
    const state = { prototypeInteractionEditor: { nodeId: connection.nodeId, interactionId: name },
      prototypeConnectionSelection: connection, selected, unknown };
    assert.deepEqual(closePrototypeInteractionEditorStateFromControl(state), { hadConnectionSelection: true });
    assert.equal(state.prototypeInteractionEditor, null);assert.equal(state.prototypeConnectionSelection, null);
    assert.equal(state.selected, selected);assert.equal(state.unknown, unknown);
  });
}

test('Close clears a non-canvas editor without inventing a connection or a second presentation owner', () => {
  const state = { prototypeInteractionEditor: { nodeId: 'frame', interactionId: 'navigate' }, prototypeConnectionSelection: null };
  assert.deepEqual(closePrototypeInteractionEditorStateFromControl(state), { hadConnectionSelection: false });
  assert.deepEqual(state, { prototypeInteractionEditor: null, prototypeConnectionSelection: null });
  assert.deepEqual(closePrototypeInteractionEditorStateFromControl(state), { hadConnectionSelection: false });
  assert.equal('setPrototypeInteractionEditorShiftHidden' in nativeEditorState, false);
});

for (const value of [null, undefined, false, 'foreign']) {
  test(`invalid Close state ${String(value)} fails without creating state`, () => {
    assert.deepEqual(closePrototypeInteractionEditorStateFromControl(value), { hadConnectionSelection: false });
  });
}

test('cancel rolls back only the exact newly-added interaction that still has no action', () => {
  const editor = { nodeId: 'frame', interactionId: 'new-interaction', provisional: true };
  assert.equal(provisionalPrototypeInteractionShouldRollback(editor, { id: 'new-interaction', actions: [] }), true);
  assert.equal(provisionalPrototypeInteractionShouldRollback(editor, { id: 'new-interaction' }), true);
  assert.equal(provisionalPrototypeInteractionShouldRollback(editor, { id: 'new-interaction', actions: [{ navigationType: 'NAVIGATE', destinationId: 'next' }] }), false);
  assert.equal(provisionalPrototypeInteractionShouldRollback({ ...editor, provisional: false }, { id: 'new-interaction', actions: [] }), false);
  assert.equal(provisionalPrototypeInteractionShouldRollback(editor, { id: 'foreign', actions: [] }), false);
  assert.equal(provisionalPrototypeInteractionShouldRollback({ ...editor, interactionId: '' }, { id: '', actions: [] }), false);
});

test('history undo clears only native references whose exact actions disappeared', () => {
  const editor = { nodeId: '524:1790', interactionId: 'created-wire', actionIndex: 0 };
  const connection = { ...editor }, unrelated = { preserved: true }, seen = [];
  const state = { prototypeInteractionEditor: editor, prototypeConnectionSelection: connection, unrelated };
  assert.deepEqual(reconcilePrototypeInteractionStateAfterHistory(state, reference => { seen.push(reference);return false; }),
    { clearedConnectionSelection: true, clearedInteractionEditor: true });
  assert.deepEqual(seen, [connection, editor]);assert.equal(state.prototypeConnectionSelection, null);
  assert.equal(state.prototypeInteractionEditor, null);assert.equal(state.unrelated, unrelated);
});

test('history restore preserves exact editor, connection, canvas anchor and provisional cursor references', () => {
  const canvasAnchor = { x: 600, y: 427 }, provisionalHistoryCursor = { privateCursor: true };
  const editor = { nodeId: '524:1790', interactionId: 'existing-wire', actionIndex: 0, canvasAnchor, provisionalHistoryCursor };
  const connection = { nodeId: editor.nodeId, interactionId: editor.interactionId, actionIndex: 0 };
  const state = { prototypeInteractionEditor: editor, prototypeConnectionSelection: connection };
  assert.deepEqual(reconcilePrototypeInteractionStateAfterHistory(state, candidate => candidate === editor || candidate === connection),
    { clearedConnectionSelection: false, clearedInteractionEditor: false });
  assert.equal(state.prototypeInteractionEditor, editor);assert.equal(state.prototypeConnectionSelection, connection);
  assert.equal(state.prototypeInteractionEditor.canvasAnchor, canvasAnchor);
  assert.equal(state.prototypeInteractionEditor.provisionalHistoryCursor, provisionalHistoryCursor);
});

for (const missing of ['editor', 'connection']) {
  test(`history independently retires a missing ${missing} while retaining the other exact native owner`, () => {
    const editor = { nodeId: 'source', interactionId: 'editor', actionIndex: 0 };
    const connection = { nodeId: 'source', interactionId: 'connection', actionIndex: 1 };
    const state = { prototypeInteractionEditor: editor, prototypeConnectionSelection: connection };
    const absent = missing === 'editor' ? editor : connection;
    assert.deepEqual(reconcilePrototypeInteractionStateAfterHistory(state, reference => reference !== absent),
      { clearedConnectionSelection: missing === 'connection', clearedInteractionEditor: missing === 'editor' });
    assert.equal(state.prototypeInteractionEditor, missing === 'editor' ? null : editor);
    assert.equal(state.prototypeConnectionSelection, missing === 'connection' ? null : connection);
  });
}

test('history reconciliation with no active references never fabricates resolver reads', () => {
  const state = { prototypeInteractionEditor: null, prototypeConnectionSelection: null };
  assert.deepEqual(reconcilePrototypeInteractionStateAfterHistory(state, () => { throw Error('unexpected action lookup'); }),
    { clearedConnectionSelection: false, clearedInteractionEditor: false });
});

test('an invalid history resolver cannot retire valid native state', () => {
  const editor = { nodeId: 'source', interactionId: 'wire', actionIndex: 0 }, connection = { ...editor };
  const state = { prototypeInteractionEditor: editor, prototypeConnectionSelection: connection };
  assert.deepEqual(reconcilePrototypeInteractionStateAfterHistory(state, null),
    { clearedConnectionSelection: false, clearedInteractionEditor: false });
  assert.equal(state.prototypeInteractionEditor, editor);assert.equal(state.prototypeConnectionSelection, connection);
  assert.deepEqual(reconcilePrototypeInteractionStateAfterHistory(null, () => true),
    { clearedConnectionSelection: false, clearedInteractionEditor: false });
});

test('Videos fixture retains its canonical selected video-to-Pause action and exact canvas anchor through history', () => {
  const [interaction] = videoFixture.source.prototypeInteractions, [action] = interaction.actions;
  assert.equal(videoFixture.pageId, '32:1261');assert.equal(videoFixture.source.id, '1045:2262');
  assert.equal(interaction.id, '628:1578');assert.equal(interaction.event.interactionType, 'ON_CLICK');
  assert.equal(action.destinationId, videoFixture.destination.id);assert.equal(action.navigationType, 'NAVIGATE');
  assert.equal(action.connectionType, 'INTERNAL_NODE');
  const editor = { nodeId: videoFixture.source.id, interactionId: interaction.id, actionIndex: 0, canvasAnchor: { x: 600, y: 427 } };
  const connection = { nodeId: editor.nodeId, interactionId: interaction.id, actionIndex: 0 };
  const state = { prototypeInteractionEditor: editor, prototypeConnectionSelection: connection };
  reconcilePrototypeInteractionStateAfterHistory(state, reference => reference.interactionId === interaction.id);
  assert.equal(state.prototypeInteractionEditor, editor);assert.equal(state.prototypeConnectionSelection, connection);
  assert.deepEqual(editor.canvasAnchor, { x: 600, y: 427 });
});

test('actual initial native state retains canonical references without duplicate React menu or Shift defaults', () => {
  const page = { id: 'page', topLevelIds: [] }, state = createInitialState({ pages: [page] }, [], () => [page]);
  assert.equal(state.prototypeInteractionEditor, null);assert.equal(state.prototypeConnectionSelection, null);
  assert.equal(state.prototypeMatchingInteractionSelection, null);assert.equal(state.prototypeConnectionDrag, null);
  assert.equal(Object.hasOwn(state, 'prototypeInteractionMenu'), false);
  assert.equal(Object.hasOwn(state, 'prototypeInteractionEditorShiftHidden'), false);
});
