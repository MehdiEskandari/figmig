import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ entryPoints: [fileURLToPath(new URL('src/features/projects/projects-store.ts', import.meta.url))], bundle: true, write: false, platform: 'node', format: 'esm', target: 'es2022' });
const { createProjectsStore } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
test('archive expansion survives same-workspace refresh and route changes, but resets for another workspace', () => {
  const store = createProjectsStore();
  const list = { kind: 'list', workspaceId: 'first', loading: false, active: [], archived: [], showArchived: true, showUpgrade: false };
  store.getState().present(list); store.getState().setArchivedExpanded(true);
  store.getState().present({ ...list, loading: true }); assert.equal(store.getState().archivedExpanded, true);
  store.getState().present({ kind: 'detail', workspaceId: 'first', loading: false, id: 'a', name: 'Project', cards: [], renameId: '', selectedIds: [] });
  store.getState().present(list); assert.equal(store.getState().archivedExpanded, true);
  store.getState().present({ ...list, workspaceId: 'second' }); assert.equal(store.getState().archivedExpanded, false);
  assert.equal(createProjectsStore().getState().model, null);
});
