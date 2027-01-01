import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { build } from 'esbuild';
import { projectQuickToolbarPresentation } from './viewer-app/quick-toolbar-react-adapter.js';

// Exercise the actual entry and stores. Replacing only React's DOM renderer
// makes root ownership observable without claiming browser/layout coverage.
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('./src/main.tsx', import.meta.url))],
  bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
  plugins: [{ name: 'quick-toolbar-bootstrap-renderer', setup(builder) {
    builder.onResolve({ filter: /^react-dom(?:\/client)?$/ }, args => ({ path: args.path, namespace: 'bootstrap-renderer' }));
    builder.onLoad({ filter: /.*/, namespace: 'bootstrap-renderer' }, () => ({
      contents: 'export const createRoot=node=>({render:element=>globalThis.__mounts.push([node.id,element.type.name])}); export const createPortal=element=>element; export const flushSync=callback=>callback();', loader: 'js',
    }));
  } }],
});
const entry = Buffer.from(outputFiles[0].contents).toString();
const plain = value => JSON.parse(JSON.stringify(value));
const empty = { toolbar: '', draw: '', vectorMore: false, imageMore: false, crop: false, cropSubmenu: '' };
function bootstrap(mode) {
  const mounts = [], window = {}, document = {
    activeElement: null,
    documentElement: { dataset: { figmigSurface: mode === 'player' ? 'prototype' : 'design' } },
    getElementById: id => mode === 'missing-host' && id === 'editor-quick-toolbar-root' ? null : { id, dataset: {} },
  };
  vm.runInNewContext(entry, { window, document, __mounts: mounts, require: createRequire(import.meta.url), module: { exports: {} }, exports: {}, process, console, setTimeout, clearTimeout, AbortController, URL }, { timeout: 10000 });
  return { ui: window.FigmigEditorUI, mounts };
}
function harness() {
  const calls = [], context = { scopeKey: 'actor:document', pageId: 'page', ownerKey: 'selection', available: true };
  let snapshot = projectQuickToolbarPresentation({ activeTool: 'move', mode: 'design' });
  const engine = {
    context() { calls.push('context'); return context; },
    read() { calls.push('read'); return snapshot; },
    execute() { calls.push('execute'); return true; },
    beginCropDrag() { calls.push('crop'); return true; },
    importFiles() { calls.push('import'); },
  };
  return { engine, context, calls, setSnapshot: value => { snapshot = projectQuickToolbarPresentation(value); } };
}

test('entry mounts one toolbar owner and defers presentation until native bootstrap is ready', () => {
  const { ui, mounts } = bootstrap('editor'), h = harness(); h.context.available = false;
  ui.connectQuickToolbar(h.engine);
  assert.equal(mounts.filter(([id, component]) => id === 'editor-quick-toolbar-root' && component === 'QuickToolbar').length, 1);
  assert.equal(h.calls.includes('read'), false);
  assert.equal(ui.openQuickToolbarMenu('move-tools'), false);
  h.context.available = true; ui.publishQuickToolbar();
  assert.equal(ui.openQuickToolbarMenu('move-tools', { toggle: false, focus: true }), true);
  assert.equal(ui.readQuickToolbarMenus().toolbar, 'move-tools');
  ui.closeQuickToolbarMenus({ only: 'toolbar' });
  assert.deepEqual(plain(ui.readQuickToolbarMenus()), empty);
});

test('player and absent toolbar host never mount the toolbar or call a native port', () => {
  for (const mode of ['player', 'missing-host']) {
    const { ui, mounts } = bootstrap(mode), h = harness();
    ui.connectQuickToolbar(h.engine); ui.publishQuickToolbar();
    assert.equal(ui.openQuickToolbarMenu('actions'), false);
    ui.closeQuickToolbarMenus({ restore: true });
    assert.deepEqual(plain(ui.readQuickToolbarMenus()), empty);
    assert.equal(ui.publishQuickToolbarCropZoom({ context: h.context, zoom: 23, scale: 1.23 }), false);
    assert.deepEqual(h.calls, []);
    assert.equal(mounts.filter(([id]) => id === 'editor-quick-toolbar-root').length, 0);
    if (mode === 'player') assert.deepEqual(plain(mounts), [['editor-inspector-frame-root', 'PrototypeCommentsShell'], ['viewer-comments-shell', 'CommentsPanel'], ['editor-comments-canvas-root', 'CommentsCanvas'], ['share-modal-root', 'SharingDialog']]);
  }
});

test('native menu reads retire a changed page without recursively rebuilding presentation', () => {
  const { ui } = bootstrap('editor'), h = harness(); ui.connectQuickToolbar(h.engine);
  ui.openQuickToolbarMenu('actions');
  const reads = h.calls.filter(value => value === 'read').length;
  const menus = ui.readQuickToolbarMenus(); assert.equal(menus.toolbar, 'actions'); assert.equal(Object.isFrozen(menus), true);
  h.context.pageId = 'another-page';
  assert.deepEqual(plain(ui.readQuickToolbarMenus()), empty);
  assert.equal(h.calls.filter(value => value === 'read').length, reads);
  assert.equal(menus.toolbar, 'actions', 'A previously detached value is immutable');
});

test('crop fast publication accepts only the existing source and performs no full presentation read', () => {
  const { ui } = bootstrap('editor'), h = harness();
  h.setSnapshot({ mode: 'design', activeTool: 'move', image: { visible: true, mode: 'crop', cropZoom: 0, cropScale: 1 } });
  ui.connectQuickToolbar(h.engine);
  const context = { ...h.context }, reads = h.calls.filter(value => value === 'read').length;
  assert.equal(ui.publishQuickToolbarCropZoom({ context, zoom: 37, scale: 1.37 }), true);
  assert.equal(h.calls.filter(value => value === 'read').length, reads);
  h.context.ownerKey = 'different-image';
  assert.equal(ui.publishQuickToolbarCropZoom({ context, zoom: 42, scale: 1.42 }), false);
  assert.equal(h.calls.filter(value => value === 'read').length, reads);
});

test('HTML retains one empty React host while the component owns the toolbar and input', async () => {
  const html = await readFile(new URL('./index.html', import.meta.url), 'utf8');
  assert.equal((html.match(/id="editor-quick-toolbar-root"/g) || []).length, 1);
  for (const id of ['quick-toolbar', 'quick-image-file-input']) assert.equal(html.includes(`id="${id}"`), false, id);
});
