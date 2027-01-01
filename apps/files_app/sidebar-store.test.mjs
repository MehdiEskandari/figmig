import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('src/features/sidebar/sidebar-store.ts', import.meta.url))],
  bundle: true, write: false, platform: 'node', format: 'esm', target: 'es2022',
});
const { createSidebarStore } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

test('controller updates retain local search and collapse state; app instances are isolated', () => {
  const first = createSidebarStore();
  const second = createSidebarStore();
  first.getState().toggleStarred();
  first.getState().setSearch('a pending query');
  first.getState().setSearchActiveIndex(2);
  first.getState().update({ route: 'drafts', unreadCount: 4, starred: [{ id: 'a', title: 'A', href: '/design/?doc=a' }] });
  assert.equal(first.getState().starredExpanded, false);
  assert.equal(first.getState().searchValue, 'a pending query');
  assert.equal(first.getState().searchActiveIndex, 2);
  assert.equal(second.getState().route, 'recents');
  assert.equal(second.getState().starredExpanded, true);
  assert.deepEqual(second.getState().starred, []);
});

test('select and dismiss publish one type command and clear stale query/keyboard selection', () => {
  const store = createSidebarStore();
  const commands = [];
  store.getState().connect({ filterType: type => commands.push(type) });
  store.getState().setSearch('Type: des');
  store.getState().setSearchActiveIndex(0);
  store.getState().selectSearchType('design');
  assert.deepEqual(commands, ['design']);
  assert.equal(store.getState().searchValue, '');
  assert.equal(store.getState().searchActiveIndex, -1);
  assert.equal(store.getState().searchOpen, false);
  store.getState().selectSearchType('');
  assert.deepEqual(commands, ['design', 'all-files']);
  assert.equal(store.getState().searchOpen, true);
});
