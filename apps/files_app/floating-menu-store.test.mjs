import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

async function load(relative) {
  const { outputFiles } = await build({ entryPoints: [fileURLToPath(new URL(relative, import.meta.url))], bundle: true, write: false, platform: 'node', format: 'esm', target: 'es2022' });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
}
const { createFloatingMenuStore } = await load('src/features/menus/floating-menu-store.ts');
const { notificationSubtitle } = await load('src/features/menus/notification-model.ts');

test('refreshing menu data preserves transient state; changing or dismissing menus resets it', () => {
  const first = createFloatingMenuStore(); const second = createFloatingMenuStore();
  first.getState().present({ type: 'account', theme: 'dark' });
  first.getState().setAccountSubmenu(true);
  first.getState().present({ type: 'account', theme: 'light' });
  assert.equal(first.getState().accountSubmenu, true);
  assert.equal(first.getState().model.theme, 'light');
  assert.equal(second.getState().accountSubmenu, false);
  first.getState().present({ type: 'notifications', rows: [] });
  assert.equal(first.getState().accountSubmenu, false);
  first.getState().setNotificationFilter(true);
  first.getState().present({ type: 'notifications', rows: [{ id: 'incoming' }] });
  assert.equal(first.getState().notificationFilterOpen, true);
  first.getState().clear();
  assert.equal(first.getState().notificationFilterOpen, false);
  assert.equal(first.getState().model, null);
});
test('notification copy preserves title-only and reaction messages as text for React encoding', () => {
  assert.equal(notificationSubtitle({ kind: 'comment_reaction', title: 'Reacted <img src=x>', body: '', documentName: '' }), 'Reacted <img src=x>');
  assert.equal(notificationSubtitle({ kind: 'comment_reply', documentName: 'Design' }), 'Replied to a comment · Design');
  assert.equal(notificationSubtitle({ kind: 'document_edit_request_approved', documentName: 'Design' }), 'Edit request approved · Design');
  assert.equal(notificationSubtitle({ kind: 'unknown' }), 'New notification');
});
