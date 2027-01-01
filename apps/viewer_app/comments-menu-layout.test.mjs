import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const { outputFiles } = await build({ stdin: { contents: [
  "export * from './src/components/molecules/CommentsMenu';",
  "export * from './src/components/organisms/CommentsPanel';",
  "export {commentsStore} from './src/features/comments/store';",
  "export {projectCommentsPanel,projectCommentsCanvas} from './viewer-app/comments-react-adapter.js';",
  "export {createElement,Children} from 'react';",
  "export {renderToStaticMarkup} from 'react-dom/server';",
].join('\n'), resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic', banner: { js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` } });
const { CommentsMenuItem, CommentsPanel, commentsStore, projectCommentsPanel, projectCommentsCanvas, createElement, Children, renderToStaticMarkup } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

// The native CSS has a fixed 16px check column followed by the flexible label.
// These tests inspect actual React children, so a missing placeholder cannot
// silently place an otherwise-present full label inside the 16px column.
test('ordinary unchecked menu actions reserve the native check column, including disabled rows', () => {
  for (const disabled of [false, true]) {
    let clicks = 0;
    const item = CommentsMenuItem({ children: 'Mark all as read', disabled, onClick() { clicks++; } });
    const children = Children.toArray(item.props.children);
    assert.equal(item.props.role, 'menuitem');
    assert.equal(item.props['aria-checked'], undefined);
    assert.deepEqual(children.map(child => child.props.className), ['viewer-comments-menu__item-check', 'viewer-comments-menu__item-label']);
    assert.equal(children[0].props['aria-hidden'], 'true');
    assert.equal(children[1].props.children, 'Mark all as read');
    item.props.onClick(); assert.equal(clicks, disabled ? 0 : 1);
  }
  const plain = CommentsMenuItem({ children: 'Copy link', plain: true, onClick() {} });
  assert.deepEqual(Children.toArray(plain.props.children), ['Copy link'], 'One-column thread menus must not inherit a phantom check slot');
});

test('shortcut menu rows use an explicit third grid child while preserving checked semantics', () => {
  for (const checked of [false, true]) {
    const item = CommentsMenuItem({ children: 'Hide comments', shortcut: '⇧C', checked, onClick() {} });
    assert.match(item.props.className, /viewer-comments-menu__item--shortcut/);
    assert.equal(item.props.role, 'menuitemcheckbox'); assert.equal(item.props['aria-checked'], checked);
    const children = Children.toArray(item.props.children);
    assert.deepEqual(children.map(child => child.props.className), ['viewer-comments-menu__item-check', 'viewer-comments-menu__item-label', 'viewer-comments-menu__shortcut']);
    assert.equal(children[1].props.children, 'Hide comments');
    assert.equal(children[2].props.children, '⇧C');
  }
});

test('the actual local and account Settings menus keep full labels and a separate shortcut column', t => {
  commentsStore.getInitialState = commentsStore.getState;
  const context = { scopeKey: 'private', pageId: 'page', permissionKey: 'owner', available: true, panelVisible: true, player: false, canCompose: true, canAttach: true };
  let mode = 'local';
  commentsStore.getState().connect({ context: () => context, readPanel: () => projectCommentsPanel({ mode, visible: true, canMarkAllRead: false }), readCanvas: () => projectCommentsCanvas(), targetCurrent: () => false, measureSurface: () => null, execute: () => false, uploadAttachment: async () => ({}), typing() {}, clearTyping() {}, rememberEmoji() {} });
  t.after(() => commentsStore.getState().disconnect());
  for (mode of ['local', 'account']) {
    commentsStore.getState().publishPanel(); commentsStore.getState().closeMenus(); commentsStore.getState().openMenu('settings');
    const markup = renderToStaticMarkup(createElement(CommentsPanel));
    const hide = markup.match(/<button[^>]*data-vc-hide-comments=""[^>]*>([\s\S]*?)<\/button>/)?.[0];
    assert.ok(hide); assert.match(hide, /viewer-comments-menu__item--shortcut/);
    assert.match(hide, /<span class="viewer-comments-menu__item-label">Hide comments<\/span><span class="viewer-comments-menu__shortcut">⇧C<\/span>/);
    const readAll = markup.match(/<button[^>]*data-vc-mark-all-read=""[^>]*>([\s\S]*?)<\/button>/)?.[0];
    assert.ok(readAll); assert.match(readAll, /aria-disabled="true"/);
    assert.match(readAll, /<span class="viewer-comments-menu__item-check" aria-hidden="true"><\/span><span class="viewer-comments-menu__item-label">Mark all as read<\/span>/);
  }
});
