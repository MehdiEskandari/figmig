import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createFileHeaderController, FILE_HEADER_OFFLINE_EVENT, FILE_HEADER_ACCESS_EVENT } from './viewer-app/file-header-controller.js';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/file-header/store'; export { FileHeader } from './src/components/organisms/FileHeader'; export { createElement } from 'react'; export { renderToStaticMarkup } from 'react-dom/server';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic', banner: { js: `import { createRequire as nodeRequire } from 'node:module'; const require = nodeRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` } });
const { createFileHeaderStore, fileHeaderStore, FileHeader, createElement, renderToStaticMarkup } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
function harness(store = createFileHeaderStore()) {
  const calls = [];
  const snapshot = { contextKey: 'actor:doc:', fileName: 'Untitled file', displayName: 'Untitled file', branchId: '', headerVisible: true, minimized: false, canRename: true, missingFontsCount: 0, missingFontsOpen: false, offline: { visible: false, message: '' } };
  const engine = { snapshot: () => snapshot, closeOtherMenus: () => calls.push('close'), renameBranch: id => calls.push(['branch', id]), commitFileName: (name, key) => { calls.push(['rename', name, key]); snapshot.fileName = name; snapshot.displayName = name; }, setMinimized: (value, options) => { calls.push(['minimize', value, options]); snapshot.minimized = value; }, openMissingFonts: () => calls.push('fonts'), renameStateChanged: () => calls.push(['editing', store.getState().renaming]) };
  store.getState().connect(engine);
  return { store, state: () => store.getState(), snapshot, engine, calls };
}
test('header snapshot is detached and deeply immutable at the offline presentation boundary', () => {
  const h = harness(); h.snapshot.fileName = 'Outside'; h.snapshot.offline.message = 'Outside';
  assert.equal(h.state().snapshot.fileName, 'Untitled file'); assert.equal(h.state().snapshot.offline.message, '');
  assert.equal(Object.isFrozen(h.state().snapshot), true); assert.equal(Object.isFrozen(h.state().snapshot.offline), true);
  h.state().publish(); assert.equal(h.state().snapshot.fileName, 'Outside');
});
test('unchanged engine publications preserve snapshot and focus identity without notifying React', () => {
  const h = harness(); let updates = 0; h.store.subscribe(() => updates++);
  const snapshot = h.state().snapshot, focus = h.state().focus;
  h.state().publish(); h.state().publish(); assert.equal(updates, 0); assert.equal(h.state().snapshot, snapshot); assert.equal(h.state().focus, focus);
  h.state().beginRename(); h.state().setDraft('Draft'); const before = updates, editingSnapshot = h.state().snapshot, editingFocus = h.state().focus;
  h.state().publish(); assert.equal(updates, before); assert.equal(h.state().snapshot, editingSnapshot); assert.equal(h.state().focus, editingFocus); assert.equal(h.state().draft, 'Draft');
  h.snapshot.headerVisible = false; h.state().publish(); assert.equal(h.state().renaming, false); assert.equal(updates, before + 1);
});
test('rename remains unavailable before connection and for hidden, minimized or restricted titles', () => {
  const store = createFileHeaderStore(); store.getState().beginRename(); store.getState().commitRename(); assert.equal(store.getState().renaming, false);
  for (const [key, value] of [['headerVisible', false], ['minimized', true], ['canRename', false]]) {
    const h = harness(); h.snapshot[key] = value; h.state().beginRename(); assert.equal(h.state().renaming, false); assert.deepEqual(h.calls, []);
  }
});
test('title rename selects a canonical draft and preserves edits over unrelated or remote publications', () => {
  const h = harness(); h.state().beginRename(); assert.equal(h.state().draft, 'Untitled file'); assert.equal(h.state().focus.target, 'input');
  h.state().setDraft('User draft'); h.snapshot.fileName = 'Remote name'; h.snapshot.displayName = 'Remote name'; h.snapshot.offline = { visible: true, message: 'Pending' };
  h.state().publish(); assert.equal(h.state().draft, 'User draft'); assert.equal(h.state().snapshot.fileName, 'Remote name');
  h.state().beginRename(); assert.equal(h.state().draft, 'User draft'); assert.deepEqual(h.calls, ['close', ['editing', true]]);
});
test('commit trims the draft once before blur can reenter and preserves title focus', () => {
  const h = harness(); h.state().beginRename(); const session = h.state().renameSession; h.state().setDraft('  New title  ', session);
  h.store.subscribe(state => { if (!state.renaming) state.commitRename({ session }); });
  h.state().commitRename({ session, focusTrigger: true }); h.state().commitRename({ session });
  assert.equal(h.state().focus.target, 'title'); assert.equal(h.state().renaming, false); assert.equal(h.state().snapshot.fileName, 'New title');
  assert.deepEqual(h.calls.filter(Array.isArray), [['editing', true], ['editing', false], ['rename', 'New title', 'actor:doc:']]);
});
test('empty drafts preserve latest canonical title and Escape cancellation never writes a document', () => {
  const h = harness(); h.state().beginRename(); h.state().setDraft(' '); h.snapshot.fileName = 'Remote newest'; h.state().commitRename();
  assert.deepEqual(h.calls.at(-1), ['rename', 'Remote newest', 'actor:doc:']);
  h.state().beginRename(); h.state().setDraft('Cancelled'); h.state().cancelRename({ focusTrigger: true }); h.state().commitRename();
  assert.equal(h.state().snapshot.fileName, 'Remote newest'); assert.equal(h.state().focus.target, 'title'); assert.equal(h.calls.filter(call => call[0] === 'rename').length, 1);
});
test('branch activation delegates to branch domain dialog without editing or renaming the main file', () => {
  const h = harness(); h.snapshot.branchId = 'branch-a'; h.snapshot.contextKey += 'branch-a'; h.snapshot.displayName = 'Untitled file / Feature'; h.state().beginRename();
  assert.equal(h.state().renaming, false); assert.equal(h.state().draft, ''); assert.deepEqual(h.calls, ['close', ['branch', 'branch-a']]);
});
test('actor/document/branch replacements and hidden or minimized surfaces retire old rename callbacks', () => {
  for (const change of [h => { h.snapshot.contextKey = 'other:doc:'; }, h => { h.snapshot.branchId = 'branch'; }, h => { h.snapshot.headerVisible = false; }, h => { h.snapshot.minimized = true; }, h => { h.snapshot.canRename = false; }, h => h.state().connect({ ...h.engine })]) {
    const h = harness(); h.state().beginRename(); const session = h.state().renameSession; h.state().setDraft('Stale', session); change(h); h.state().commitRename({ session });
    assert.equal(h.state().renaming, false); assert.equal(h.calls.some(call => call[0] === 'rename'), false);
  }
});
test('retained input handlers cannot alter a later draft even in the same document', () => {
  const h = harness(); h.state().beginRename(); const session = h.state().renameSession; h.state().cancelRename(); h.state().beginRename(); h.state().setDraft('Current');
  h.state().setDraft('Old', session); h.state().commitRename({ session }); h.state().cancelRename({ session });
  assert.equal(h.state().renaming, true); assert.equal(h.state().draft, 'Current'); assert.equal(h.calls.some(call => call[0] === 'rename'), false);
});
test('replacement during close or commit publication cannot send the retired document command', () => {
  for (const phase of ['open', 'commit']) {
    const h = harness();
    if (phase === 'open') h.engine.closeOtherMenus = () => { h.snapshot.contextKey = 'replacement'; };
    h.state().beginRename();
    if (phase === 'commit') { h.state().setDraft('Retired'); h.engine.renameStateChanged = () => { if (!h.state().renaming) h.snapshot.contextKey = 'replacement'; }; h.state().commitRename(); }
    assert.equal(h.state().renaming, false); assert.equal(h.calls.some(call => call[0] === 'rename'), false);
  }
});
test('new draft opened synchronously during commit publication retires the original commit', () => {
  const h = harness(); h.state().beginRename(); h.state().setDraft('Old'); let opened = false;
  h.store.subscribe(state => { if (!state.renaming && !opened) { opened = true; state.beginRename(); state.setDraft('New'); } });
  h.state().commitRename(); assert.equal(h.state().draft, 'New'); assert.equal(h.state().renaming, true); assert.equal(h.calls.some(call => call[0] === 'rename'), false);
});
test('minimize, expand and fonts stay engine-owned and mirror the engine result', () => {
  const h = harness(); h.state().beginRename(); h.state().setDraft('Discarded'); h.state().setMinimized(true);
  assert.equal(h.state().renaming, false); assert.equal(h.state().snapshot.minimized, true);
  h.state().toggleMinimized(); h.state().openMissingFonts();
  assert.deepEqual(h.calls.slice(-3), [['minimize', true, { focusTrigger: true }], ['minimize', false, { focusTrigger: true }], 'fonts']);
  h.engine.setMinimized = () => {}; h.state().setMinimized(true); assert.equal(h.state().snapshot.minimized, false);
});
test('header rendering preserves single controls, safe text and minimized direct-child hierarchy', () => {
  const h = harness(fileHeaderStore); h.snapshot.displayName = '<img src=x onerror=alert(1)> & File'; h.snapshot.offline = { visible: true, message: '<unsafe> pending' }; h.state().publish();
  fileHeaderStore.getInitialState = fileHeaderStore.getState;
  const markup = renderToStaticMarkup(createElement(FileHeader));
  assert.ok(markup.includes('&lt;img src=x onerror=alert(1)&gt; &amp; File')); assert.ok(!markup.includes('<img'));
  for (const id of ['sidebar-file-title-button', 'sidebar-file-title-input', 'sidebar-minimized-expand-button', 'sidebar-minimize-ui-trigger', 'sidebar-title-menu-trigger', 'url-import-trigger', 'missing-fonts-trigger']) assert.equal(markup.split(`id="${id}"`).length - 1, 1, id);
  assert.match(markup, /class="sidebar-toolbar-actions"><span[^>]+sidebar-toolbar-status-slot/);
  assert.ok(!markup.includes('editor-project-menu-trigger-root')); assert.ok(!markup.includes('editor-url-import-trigger-root'));
});
test('adapter mirrors loader-owned offline presentation and retires its previous subscription', () => {
  const win = new EventTarget(); let offline = { visible: true, message: 'Offline local fixture' }, engine, published = 0;
  win.FigmaViewerOffline = { headerStatus: () => offline };
  const calls = [], ui = { connectFileHeader: value => { engine = value; }, publishFileHeader: () => published++, beginFileRename: () => calls.push('begin'), cancelFileRename: options => calls.push(['cancel', options]), isFileRenaming: () => true };
  const opts = { windowRef: win, editorUi: ui, getSnapshot: () => ({ contextKey: 'current' }), closeOtherMenus: () => calls.push('close'), renameBranch: id => calls.push(['branch', id]), commitFileName: (name, key) => calls.push(['rename', name, key]), setMinimized: value => calls.push(['minimized', value]), openMissingFonts: () => calls.push('fonts'), renameStateChanged: () => calls.push('state') };
  const first = createFileHeaderController(opts); assert.equal(engine.snapshot().offline.message, 'Offline local fixture');
  const second = createFileHeaderController(opts); offline = { visible: false, message: '' }; win.dispatchEvent(new Event(FILE_HEADER_OFFLINE_EVENT)); assert.equal(published, 1); assert.equal(engine.snapshot().offline.visible, false);
  first.dispose(); win.dispatchEvent(new Event(FILE_HEADER_OFFLINE_EVENT)); assert.equal(published, 2);
  second.startFileTitleRename(); second.cancelFileTitleRename({ focusTrigger: true }); assert.equal(second.isFileTitleRenaming(), true); assert.deepEqual(calls, ['begin', ['cancel', { focusTrigger: true }]]);
  second.dispose(); win.dispatchEvent(new Event(FILE_HEADER_OFFLINE_EVENT)); assert.equal(published, 2);
});
test('session grant enables the title immediately and revocation retires an active draft and its callbacks', () => {
  const h = harness(), win = new EventTarget(); h.snapshot.canRename = false;
  const ui = { connectFileHeader: engine => h.state().connect(engine), publishFileHeader: () => h.state().publish(), beginFileRename: () => h.state().beginRename(), cancelFileRename: options => h.state().cancelRename(options), isFileRenaming: () => h.state().renaming };
  const args = { ...h.engine, getSnapshot: () => h.snapshot, windowRef: win, editorUi: ui };
  const old = createFileHeaderController(args), current = createFileHeaderController(args);
  let updates = 0; h.store.subscribe(() => updates++);
  h.snapshot.canRename = true; win.dispatchEvent(new Event(FILE_HEADER_ACCESS_EVENT));
  assert.equal(h.state().snapshot.canRename, true); assert.equal(updates, 1);
  current.startFileTitleRename(); h.state().setDraft('Revoked draft'); const session = h.state().renameSession;
  h.snapshot.canRename = false; win.dispatchEvent(new Event(FILE_HEADER_ACCESS_EVENT));
  assert.equal(h.state().snapshot.canRename, false); assert.equal(h.state().renaming, false); assert.equal(h.state().draft, '');
  h.state().commitRename({ session }); assert.equal(h.calls.some(call => call[0] === 'rename'), false);
  old.dispose(); h.snapshot.canRename = true; win.dispatchEvent(new Event(FILE_HEADER_ACCESS_EVENT)); assert.equal(h.state().snapshot.canRename, true);
  current.dispose(); const before = updates; h.snapshot.canRename = false; win.dispatchEvent(new Event(FILE_HEADER_ACCESS_EVENT)); assert.equal(updates, before);
});
