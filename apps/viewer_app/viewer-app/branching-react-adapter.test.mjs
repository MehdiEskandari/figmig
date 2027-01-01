import test from 'node:test';
import assert from 'node:assert/strict';
import { createBranchingReactAdapter } from './branching-react-adapter.js';
test('branching adapter passes typed ids/context and keeps domain commands outside the interface', async () => {
  let connection; const calls = [], snapshot = { scopeKey: 'fixture' }, context = { scopeKey: 'fixture', signal: new AbortController().signal, isCurrent: () => true };
  const adapter = createBranchingReactAdapter({
    getBranchingSnapshot: id => { calls.push(['snapshot', id]); return snapshot; },
    executeBranchingCommand: async (command, owner) => { calls.push(['command', command, owner]); return true; },
    closeOtherMenus: () => calls.push(['close-other']), flashToolHint: (message, duration) => calls.push(['hint', message, duration]),
    editorUi: { connectBranching: engine => { connection = engine; }, publishBranching: () => calls.push(['publish']), openBranching: options => calls.push(['open', options]), closeBranching: options => calls.push(['close', options]), executeBranching: command => { calls.push(['run', command]); return Promise.resolve(true); } },
  });
  assert.equal(connection.snapshot('branch-a'), snapshot); const command = { type: 'rename', branchId: 'branch-a', name: 'New' };
  assert.equal(await connection.execute(command, context), true); assert.deepEqual(calls.at(-1), ['command', command, context]);
  connection.closeOtherMenus(); connection.showHint('Saved', 1200); adapter.publishBranching(); adapter.openBranching({ view: 'manage' }); adapter.closeBranching({ focusTrigger: true });
  assert.equal(await adapter.executeBranching(command), true); assert.deepEqual(calls.at(-1), ['run', command]);
});
test('missing React bridge fails explicitly instead of retaining a second owner', () => {
  assert.throws(() => createBranchingReactAdapter({ editorUi: null }), /could not load/);
});
