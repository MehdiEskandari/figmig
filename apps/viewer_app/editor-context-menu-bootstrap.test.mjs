import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { build } from 'esbuild';

// Execute the real entry and stores; only the React DOM host is replaced so the
// test observes bootstrap ownership without pretending to exercise a browser.
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('./src/main.tsx', import.meta.url))],
  bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
  plugins: [{ name: 'context-menu-bootstrap-renderer', setup(builder) {
    builder.onResolve({ filter: /^react-dom(?:\/client)?$/ }, args => ({ path: args.path, namespace: 'bootstrap-renderer' }));
    builder.onLoad({ filter: /.*/, namespace: 'bootstrap-renderer' }, () => ({
      contents: 'export const createRoot=node=>({render:element=>globalThis.__mounts.push([node.id,element.type.name])}); export const createPortal=element=>element; export const flushSync=callback=>callback();', loader: 'js',
    }));
  } }],
});
const entry = Buffer.from(outputFiles[0].contents).toString();
function bootstrap(mode) {
  const mounts = [], window = {}, document = {
    activeElement: null,
    documentElement: { dataset: { figmigSurface: mode === 'player' ? 'prototype' : 'design' } },
    getElementById: id => mode === 'missing-host' && id === 'editor-context-menu-root' ? null : { id, dataset: {} },
  };
  vm.runInNewContext(entry, { window, document, __mounts: mounts, require: createRequire(import.meta.url), module: { exports: {} }, exports: {}, process, console, setTimeout, clearTimeout, AbortController, URL }, { timeout: 10000 });
  return { ui: window.FigmigEditorUI, mounts };
}
const request = scope => ({
  id: 'native-request', scope: { ...scope }, x: 30, y: 40, surfaceClass: '', edgeInset: 12,
  focusFirstItem: false, expandedTriggerElement: null, returnFocusElement: null, returnFocusTarget: '',
  items: [{ type: 'action', key: 'root:0', action: 'copy', id: 'node', label: 'Copy', hint: '', targetPageId: '', role: 'menuitem', ariaLabel: '', ariaKeyshortcuts: '', shortcut: [], icon: '', iconSpace: false, active: false, danger: false, disabled: false, submenu: false }],
});

test('editor context-menu entry mounts once and uses real scope-aware open/close publication', () => {
  const { ui, mounts } = bootstrap('editor'), calls = [];
  const context = { scopeKey: 'actor:document', pageId: 'page', ownerKey: 'selection:1', available: false };
  ui.connectEditorContextMenu({ context: () => context, children: () => [], execute: () => false, closed: id => calls.push(id), focusCanvas() {} });
  assert.equal(ui.openEditorContextMenu(request(context)), false, 'Native readiness remains authoritative');
  context.available = true;
  assert.equal(ui.openEditorContextMenu(request(context)), true);
  assert.equal(ui.isEditorContextMenuOpen(), true);
  context.ownerKey = 'selection:2';
  assert.equal(ui.isEditorContextMenuOpen(), false, 'The first read retires an obsolete selection');
  assert.deepEqual(calls, ['native-request']);
  ui.openEditorContextMenu(request(context));
  context.pageId = 'next-page';
  ui.publishEditorContextMenu();
  assert.equal(ui.isEditorContextMenuOpen(), false);
  ui.openEditorContextMenu(request(context));
  ui.closeEditorContextMenu({ restoreFocus: true });
  assert.equal(ui.isEditorContextMenuOpen(), false);
  assert.equal(mounts.filter(([id, component]) => id === 'editor-context-menu-root' && component === 'EditorContextMenu').length, 1);
  assert.equal(mounts.filter(([id, component]) => id === 'editor-sidebar-page-menu-root' && component === 'SidebarPageContextMenu').length, 1, 'Pages retains its separate owner');
});

test('prototype and missing context-menu host neither mount nor read any native engine callback', () => {
  for (const mode of ['player', 'missing-host']) {
    const { ui, mounts } = bootstrap(mode), reads = [];
    ui.connectEditorContextMenu(new Proxy({}, { get(_target, property) { reads.push(property); throw new Error(`Unavailable native read: ${String(property)}`); } }));
    assert.equal(ui.openEditorContextMenu(request({ scopeKey: 'document', pageId: 'page', ownerKey: 'selection' })), false);
    ui.publishEditorContextMenu();
    ui.closeEditorContextMenu({ restoreFocus: true });
    assert.equal(ui.isEditorContextMenuOpen(), false);
    assert.deepEqual(reads, []);
    assert.equal(mounts.filter(([id]) => id === 'editor-context-menu-root').length, 0);
    if (mode === 'player') assert.deepEqual(mounts.map(row => Array.from(row)), [['editor-inspector-frame-root', 'PrototypeCommentsShell'], ['viewer-comments-shell', 'CommentsPanel'], ['editor-comments-canvas-root', 'CommentsCanvas'], ['share-modal-root', 'SharingDialog']], 'Only the shared Comments carrier, one panel/canvas owner and Sharing dialog mount; editor Context remains absent');
  }
});

test('HTML retains one global React host and the separate Pages host without duplicate legacy shells', async () => {
  const html = await readFile(new URL('./index.html', import.meta.url), 'utf8');
  assert.equal((html.match(/id="editor-context-menu-root"/g) || []).length, 1);
  assert.equal((html.match(/id="editor-sidebar-page-menu-root"/g) || []).length, 1);
  for (const id of ['context-menu', 'context-submenu', 'context-nested-submenu']) assert.ok(!html.includes(`id="${id}"`), id);
});
