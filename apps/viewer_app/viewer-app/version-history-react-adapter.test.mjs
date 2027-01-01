import test from 'node:test';
import assert from 'node:assert/strict';
import { createVersionHistoryReactAdapter } from './version-history-react-adapter.js';
test('adapter transports fresh metadata and explicit commands without document snapshots or DOM state', async () => {
  let engine, snapshot = { entries: [] }; const calls = [];
  const editorUi = { connectVersionHistory(value) { engine = value; }, publishVersionHistory() { calls.push(['publish']); }, openVersionHistoryDialog(...args) { calls.push(['dialog-open', ...args]); }, closeVersionHistoryDialog(...args) { calls.push(['dialog-close', ...args]); }, closeVersionHistoryMenus() { calls.push(['menus-close']); } };
  const adapter = createVersionHistoryReactAdapter({ editorUi, getVersionHistorySnapshot: () => snapshot, openVersionHistory: value => calls.push(['open', value]), closeVersionHistory: value => calls.push(['close', value]), previewVersionHistoryEntry: id => { calls.push(['preview', id]); return true; }, runVersionHistoryAction: async (...args) => calls.push(['action', ...args]), saveVersionHistoryDialog: async request => { calls.push(['save', request]); return true; }, createOperationId: () => 'operation', flashToolHint: (...args) => calls.push(['hint', ...args]) });
  assert.equal(engine.snapshot(), snapshot); snapshot = { entries: [{ id: 'new' }] }; assert.equal(engine.snapshot(), snapshot);
  engine.open({ entryId: 'version' }); engine.close({ forceClose: true }); assert.equal(engine.preview('version'), true);
  await engine.runAction('restore', 'version'); const request = { mode: 'add', title: 'Title', operationId: 'operation' }; assert.equal(await engine.save(request), true);
  assert.equal(engine.createOperationId(), 'operation'); engine.showHint('Hint', 1600);
  adapter.publishVersionHistory(); adapter.openVersionHistoryDialog('edit', 'version'); adapter.closeVersionHistoryDialog({ focusAdd: true }); adapter.closeVersionHistoryMenus();
  assert.deepEqual(calls, [['open', { entryId: 'version' }], ['close', { forceClose: true }], ['preview', 'version'], ['action', 'restore', 'version'], ['save', request], ['hint', 'Hint', 1600], ['publish'], ['dialog-open', 'edit', 'version'], ['dialog-close', { focusAdd: true }], ['menus-close']]);
});
test('missing history bridge fails rather than leaving competing UI owners', () => {
  assert.throws(() => createVersionHistoryReactAdapter({ editorUi: null }), /Editor interface could not load/);
});
