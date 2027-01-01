import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ entryPoints: [fileURLToPath(new URL('src/features/selection/bulk-actions-store.ts', import.meta.url))], bundle: true, write: false, platform: 'node', format: 'esm', target: 'es2022' });
const { createBulkActionsStore } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const model = { ids: ['a', 'b'], count: 2, isTrash: false, deleteModifierHeld: false, projects: [{ id: 'project', name: 'Product' }] };

test('bulk move UI retains open state during data refresh, but retires when selection or route makes it invalid', () => {
  const store = createBulkActionsStore(); store.getState().setMoveOpen(true); assert.equal(store.getState().moveOpen, false);
  store.getState().present(model); store.getState().setMoveOpen(true);
  store.getState().present({ ...model, projects: [] }); assert.equal(store.getState().moveOpen, true);
  store.getState().present({ ...model, isTrash: true }); assert.equal(store.getState().moveOpen, false);
  store.getState().setMoveOpen(true); assert.equal(store.getState().moveOpen, false);
  store.getState().present(model); store.getState().setMoveOpen(true); store.getState().present({ ...model, count: 0 });
  assert.equal(store.getState().moveOpen, false);
});
test('trash confirmation captures independent unique IDs and can be consumed only once', () => {
  const store = createBulkActionsStore(); const ids = ['a', 'b', 'a', ''];
  store.getState().showConfirmation({ ids, singleTitle: '' }); ids.push('new');
  store.getState().present({ ...model, count: 1 });
  assert.deepEqual(store.getState().takeConfirmation().ids, ['a', 'b']);
  assert.equal(store.getState().takeConfirmation(), null);
  store.getState().showConfirmation({ ids: [], singleTitle: '' }); assert.equal(store.getState().confirmation, null);
  assert.equal(createBulkActionsStore().getState().model.count, 0);
});
