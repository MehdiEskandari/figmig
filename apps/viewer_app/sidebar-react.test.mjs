import test from 'node:test';
import { SIDEBAR_PAGES_MIN_HEIGHT } from './core/constants.js';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const load = async name => {
  const { outputFiles } = await build({ entryPoints: [fileURLToPath(new URL(`./src/features/sidebar/${name}.ts`, import.meta.url))], bundle: true, write: false, platform: 'node', format: 'esm' });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
};
const { createSidebarStore } = await load('store');
const { sidebarVisibility, sidebarPassesGlobalShortcut } = await load('policy');
test('ordinary Sidebar controls preserve native accelerators while editing and unmodified canvas keys stay isolated', () => {
  for (const key of ['f', 'z', 'Z', 'a', 'Delete', 'ArrowLeft', ' ']) {
    const event = { key, metaKey: false, ctrlKey: false };
    assert.equal(sidebarPassesGlobalShortcut(event), false);
    assert.equal(sidebarPassesGlobalShortcut({ ...event, metaKey: true }), true);
    assert.equal(sidebarPassesGlobalShortcut({ ...event, ctrlKey: true }), true);
    assert.equal(sidebarPassesGlobalShortcut({ ...event, metaKey: true }, true), false, 'inline editors retain native text editing');
    assert.equal(sidebarPassesGlobalShortcut({ ...event, ctrlKey: true, isComposing: true }), false);
  }
});
const page = (id, name = id, extra = {}) => ({ id, name, divider: name.trim() === '---', readyTargetId: '', ...extra });
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const flush = () => new Promise(resolve => setImmediate(resolve));
function harness(extra = {}, initialUi = {}) {
  const store = createSidebarStore(), calls = [], changes = [], sizes = [], contexts = [], hints = [];
  const snapshot = { scopeKey: 'actor:document', activePageId: 'a', pages: [page('a'), page('b'), page('divider', '---')], canMutate: true, minimized: false, missingFontsOpen: false, findVisible: false, devMode: false, drawMode: false, variablesOpen: false, sectionTitle: 'Layers', sectionCount: '2 visible', overlayMode: 'focus', showPreview: false, width: { value: 298, min: 298, max: 501 }, pagesHeight: { value: 180, min: SIDEBAR_PAGES_MIN_HEIGHT, max: 700 }, chromeWidth: 58, ...extra };
  let metadataKey = '', metadata;
  const engine = {
    scopeKey: () => snapshot.scopeKey,
    snapshot: () => { const next = JSON.stringify(snapshot.pages); if (next !== metadataKey) { metadataKey = next; metadata = Object.freeze(snapshot.pages.map(row => Object.freeze({ ...row }))); } return { ...snapshot, pages: metadata }; }, initialUi: () => initialUi,
    uiChanged: previous => changes.push(previous),
    execute: (command, context) => { calls.push(command); contexts.push(context); return true; },
    resize: (kind, value, phase, context) => { sizes.push({ kind, value, phase, context }); snapshot[kind === 'width' ? 'width' : 'pagesHeight'].value = value; },
    closeOtherMenus: () => {}, openFind: target => { calls.push({ type: 'find', target }); snapshot.findVisible = true; }, showHint: message => hints.push(message),
  };
  store.getState().connect(engine);
  return { store, state: () => store.getState(), snapshot, engine, calls, contexts, changes, sizes, hints };
}
const rows = [{ pageId: 'a', top: 0, bottom: 32 }, { pageId: 'b', top: 32, bottom: 64 }, { pageId: 'divider', top: 64, bottom: 96 }];
test('unconnected sidebar cannot issue page or geometry commands', async () => {
  const state = createSidebarStore().getState(); assert.equal(await state.run({ type: 'create-page' }), false); assert.equal(state.beginResize('width', 1, 0), false); assert.equal(state.beginReorder('a', 1, 0, 0), false);
});
test('publication strips document payloads and snapshots immutable page metadata only', () => {
  const h = harness(); h.snapshot.pages[0].nodes = ['private large tree']; h.snapshot.width.extra = 'private'; h.state().publish();
  assert.equal('nodes' in h.state().snapshot.pages[0], false); assert.equal('extra' in h.state().snapshot.width, false);
  assert.equal(Object.isFrozen(h.state().snapshot.pages[0]), true);
  h.snapshot.pages[0].name = 'Changed'; assert.equal(h.state().snapshot.pages[0].name, 'a'); h.state().publish();
  let count = 0; h.store.subscribe(() => count++); for (let n = 0; n < 10; n++) h.state().publish(); assert.equal(count, 0);
});
test('scalar sizing preserves page identity and command guards never project metadata', async () => {
  const h = harness(), metadata = h.state().snapshot.pages;
  h.state().beginResize('width', 1, 100); h.state().moveResize(1, 110); h.state().finishResize(1);
  assert.equal(h.state().snapshot.pages, metadata); assert.equal(h.state().snapshot.pages[0], metadata[0]);
  await h.state().run({ type: 'copy-page-link', pageId: 'a' }); let projections = 0;
  const snapshot = h.engine.snapshot; h.engine.snapshot = () => { projections++; return snapshot(); };
  for (let n = 0; n < 20; n++) assert.equal(h.contexts[0].isCurrent(), true);
  assert.equal(projections, 0);
});
test('mode and content ingress use one UI owner and native normalization', () => {
  const h = harness(); h.state().setRoute('assets'); assert.equal(h.state().ui.mode, 'assets'); assert.equal(h.state().ui.tab, 'components');
  h.state().setRoute('file'); assert.equal(h.state().ui.tab, 'layers');
  h.state().setRoute('file', 'fonts'); h.state().patchUi({ utilitiesOpen: true, query: ' SF Pro ' });
  assert.equal(h.state().ui.query, ' SF Pro '); assert.equal(h.state().ui.utilitiesOpen, true);
  h.state().patchUi({ tab: 'layers' }); assert.equal(h.state().ui.utilitiesOpen, false);
  const count = h.changes.length; h.state().patchUi({ mode: 'agents' }, { notify: false }); assert.equal(h.changes.length, count);
  assert.equal(h.state().ui.mode, 'agents');
});
test('File/Assets/Agents, Find, Fonts, Draw and Dev visibility preserve each shell contract', () => {
  const h = harness(), visible = () => sidebarVisibility(h.state().ui, h.state().snapshot);
  assert.equal(visible().pages, true); assert.equal(visible().utilities, false);
  h.state().setRoute('assets'); assert.equal(visible().modeStrip, true); assert.equal(visible().pages, false); assert.equal(visible().panelHeader, false); assert.equal(visible().layers, true);
  h.state().setRoute('agents'); assert.equal(visible().modeStrip, false); assert.equal(visible().layers, false);
  h.state().setRoute('file', 'fonts'); h.state().patchUi({ utilitiesOpen: true }); assert.equal(visible().utilitiesActive, true);
  h.snapshot.missingFontsOpen = true; h.state().publish(); assert.equal(visible().pages, false); assert.equal(visible().modeStrip, false);
  h.snapshot.missingFontsOpen = false; h.snapshot.findVisible = true; h.state().publish(); assert.equal(visible().layers, false); assert.equal(visible().panelHeader, false);
  h.snapshot.findVisible = false; h.snapshot.devMode = true; h.state().publish(); assert.equal(visible().pages, false); assert.equal(visible().utilities, false); assert.equal(visible().panelHeader, true);
  h.snapshot.devMode = false; h.snapshot.drawMode = true; h.state().publish(); assert.equal(visible().pages, true); assert.equal(visible().panelHeader, true);
});
test('rename Enter trims, accepts duplicates and closes before blur can dispatch twice', async () => {
  const h = harness(); h.engine.execute = command => { h.calls.push(command); h.state().commitRename(); return true; };
  h.state().beginRename('a'); const session = h.state().rename.session; h.state().setRenameDraft(' b ', session);
  h.state().commitRename({ session, focusPage: true }); h.state().commitRename({ session }); await flush();
  assert.deepEqual(h.calls, [{ type: 'rename-page', pageId: 'a', name: 'b' }]); assert.equal(h.state().rename, null); assert.equal(h.state().focus.pageId, 'a');
});
test('Escape cancellation rejects a late detached-input blur and replacement drafts', () => {
  const h = harness(); h.state().beginRename('a'); const session = h.state().rename.session; h.state().setRenameDraft('Uncommitted', session);
  h.state().cancelRename({ session, focusPage: true }); h.state().beginRename('b'); const replacement = h.state().rename.session;
  h.state().setRenameDraft('Old event', session); h.state().commitRename({ session });
  assert.equal(h.state().rename.pageId, 'b'); assert.equal(h.state().rename.session, replacement); assert.equal(h.state().rename.draft, 'b'); assert.deepEqual(h.calls, []);
});
test('blank and unchanged page names close without creating history commands', () => {
  const h = harness(); h.state().beginRename('a'); h.state().setRenameDraft('  ', h.state().rename.session); h.state().commitRename();
  h.state().beginRename('a'); h.state().commitRename(); assert.deepEqual(h.calls, []); assert.equal(h.state().rename, null);
});
test('rename, context and reorder retire when targets disappear or mutation permission is lost', () => {
  const h = harness(); h.state().beginRename('a'); h.snapshot.canMutate = false; h.state().publish(); assert.equal(h.state().rename, null);
  h.state().openMenu('a', 1, 2); h.snapshot.pages = [page('b')]; h.state().publish(); assert.equal(h.state().menu, null);
  h.snapshot.canMutate = true; h.snapshot.pages = [page('a'), page('b')]; h.state().publish(); h.state().beginReorder('a', 1, 0, 0); h.snapshot.pages.reverse(); h.state().publish(); assert.equal(h.state().reorder, null);
});
test('scope replacement clears private query/drafts and retires same-id stale actions', async () => {
  const h = harness(); h.state().patchUi({ query: 'private query' }); h.state().beginRename('a'); h.state().setRenameDraft('Old name', h.state().rename.session);
  h.snapshot.scopeKey = 'actor:replacement'; h.state().commitRename(); assert.deepEqual(h.calls, []); assert.equal(h.state().rename, null); assert.equal(h.state().ui.query, '');
  const gate = deferred(); h.engine.execute = (command, context) => { h.contexts.push(context); return gate.promise; };
  const command = h.state().run({ type: 'copy-page-link', pageId: 'a' }); h.snapshot.scopeKey = 'actor:third'; h.state().publish(); h.snapshot.scopeKey = 'actor:replacement'; h.state().publish();
  assert.equal(h.contexts[0].isCurrent(), false); gate.reject(new Error('Old request')); assert.equal(await command, false); assert.deepEqual(h.hints, []);
});
test('latest permission and last-page checks prevent stale mutation requests', async () => {
  const h = harness(); h.state().openMenu('a', 10, 10); h.snapshot.pages = [page('a')]; h.state().activateMenu('delete-page'); assert.deepEqual(h.calls, []);
  h.snapshot.canMutate = false; assert.equal(await h.state().run({ type: 'rename-page', pageId: 'a', name: 'New' }), false);
  assert.equal(await h.state().run({ type: 'create-page' }), false); assert.equal(await h.state().run({ type: 'copy-page-link', pageId: 'a' }), true);
});
test('context menu keyboard starts from native panel focus and skips ineligible items', () => {
  const h = harness(); h.state().openMenu('a', 10, 10); assert.equal(h.state().menu.index, -1); h.state().moveMenu('ArrowDown'); assert.equal(h.state().menu.index, 0);
  h.state().moveMenu('End'); assert.equal(h.state().menu.index, 3); h.state().moveMenu('ArrowDown'); assert.equal(h.state().menu.index, 0);
  h.snapshot.pages = [page('a')]; h.state().moveMenu('End'); assert.equal(h.state().menu.index, 2);
  h.snapshot.canMutate = false; h.state().moveMenu('End'); assert.equal(h.state().menu.index, 0);
  h.state().closeMenu(true); assert.equal(h.state().focus.target, 'page'); assert.equal(h.state().focus.pageId, 'a');
});
test('create waits for native page id, deduplicates and starts a single current rename', async () => {
  const h = harness(), gate = deferred(); h.engine.execute = command => { h.calls.push(command); return gate.promise; };
  const first = h.state().run({ type: 'create-page' }); assert.equal(await h.state().run({ type: 'create-page' }), false);
  h.snapshot.pages.push(page('new', 'Page 2')); h.snapshot.activePageId = 'new'; gate.resolve('new'); assert.equal(await first, true);
  assert.equal(h.state().rename.pageId, 'new'); assert.equal(h.calls.length, 1); assert.equal(h.state().pending.length, 0);
});
test('late created page does not replace another inline rename or reopen hidden Pages', async () => {
  const h = harness(), gate = deferred(); h.engine.execute = () => gate.promise;
  const first = h.state().run({ type: 'create-page' }); h.state().beginRename('b'); h.snapshot.pages.push(page('new')); gate.resolve('new'); await first;
  assert.equal(h.state().rename.pageId, 'b');
  h.state().setRoute('assets'); assert.equal(h.state().rename, null);
});
test('returning to the same route after retiring Create cannot reopen its inline editor', async () => {
  for (const transition of ['route', 'collapse', 'find']) {
    const h = harness(), gate = deferred(); h.engine.execute = () => gate.promise;
    const pending = h.state().run({ type: 'create-page' });
    if (transition === 'route') { h.state().setRoute('assets'); h.state().setRoute('file'); }
    if (transition === 'collapse') { h.state().patchUi({ pagesExpanded: false }); h.state().patchUi({ pagesExpanded: true }); }
    if (transition === 'find') { h.state().openFind(null); h.snapshot.findVisible = false; h.state().publish(); }
    h.snapshot.pages.push(page('new')); gate.resolve('new'); assert.equal(await pending, true); assert.equal(h.state().rename, null, transition);
  }
});
test('native command errors clear pending state and surface one current-scope hint', async () => {
  const h = harness(); h.engine.execute = () => { throw new Error('Clipboard denied'); };
  assert.equal(await h.state().run({ type: 'copy-page-link', pageId: 'a' }), false); assert.equal(h.state().pending.length, 0); assert.equal(h.hints.length, 1);
});
test('ready badge dispatch verifies latest per-page target and does not copy node data', async () => {
  const h = harness(); h.snapshot.pages[0].readyTargetId = 'frame-a'; h.state().publish();
  assert.equal(await h.state().run({ type: 'focus-ready', pageId: 'a', nodeId: 'wrong' }), false);
  assert.equal(await h.state().run({ type: 'focus-ready', pageId: 'a', nodeId: 'frame-a' }), true);
  assert.deepEqual(h.calls[0], { type: 'focus-ready', pageId: 'a', nodeId: 'frame-a' });
});
test('reorder threshold, preview and commit preserve the engine active page', async () => {
  const h = harness(); assert.equal(h.state().beginReorder('a', 7, 10, 10), true);
  assert.equal(h.state().moveReorder(7, 12, 12, rows), false); assert.equal(h.state().reorder.active, false);
  assert.equal(h.state().moveReorder(7, 10, 70, rows), true); assert.equal(h.state().reorder.targetIndex, 1);
  assert.equal(h.state().finishReorder(7), true); assert.equal(h.state().consumeClick('a'), true); assert.equal(h.state().consumeClick('a'), false); await flush();
  assert.deepEqual(h.calls, [{ type: 'reorder-page', pageId: 'a', targetIndex: 1 }]); assert.equal(h.snapshot.activePageId, 'a');
});
test('reorder pointer cancellation and unchanged order do not switch pages', async () => {
  const h = harness(); h.state().beginReorder('a', 7, 10, 10); h.state().moveReorder(7, 10, 99, rows); assert.equal(h.state().finishReorder(9), false);
  assert.equal(h.state().finishReorder(7, true), false); await flush(); assert.deepEqual(h.calls, []); assert.equal(h.state().reorder, null);
  h.state().beginReorder('a', 7, 10, 10); h.snapshot.canMutate = false; h.state().publish(); assert.equal(h.state().finishReorder(7), false);
});
test('resizing previews clamp against latest geometry bounds and commit once', () => {
  const h = harness(); assert.equal(h.state().beginResize('width', 1, 100), true); h.state().moveResize(1, 1000); assert.equal(h.snapshot.width.value, 501);
  h.snapshot.width.max = 400; h.state().moveResize(1, 900); assert.equal(h.snapshot.width.value, 400);
  h.state().finishResize(1); h.state().finishResize(1); assert.equal(h.sizes.filter(size => size.phase === 'commit').length, 1);
  assert.equal(h.state().resize, null); assert.equal(h.sizes[0].context.isCurrent(), true);
});
test('Escape restores original size while ordinary pointer termination preserves preview', () => {
  const h = harness(); h.state().beginResize('pages', 4, 100); h.state().moveResize(4, 150); assert.equal(h.snapshot.pagesHeight.value, 230);
  h.state().finishResize(4, true); assert.equal(h.snapshot.pagesHeight.value, 180); assert.equal(h.sizes.at(-1).phase, 'cancel');
  h.state().beginResize('pages', 5, 100); h.state().moveResize(5, 170); h.state().finishResize(5); assert.equal(h.snapshot.pagesHeight.value, 250); assert.equal(h.sizes.at(-1).phase, 'commit');
});
test('external hiding settles a same-scope preview but cannot persist into a replacement document', () => {
  const h = harness(); h.state().beginResize('pages', 4, 100); h.state().moveResize(4, 150); h.snapshot.findVisible = true; h.state().publish();
  assert.equal(h.state().resize, null); assert.equal(h.sizes.at(-1).phase, 'commit'); assert.equal(h.sizes.at(-1).value, 230);
  h.snapshot.findVisible = false; h.state().beginResize('width', 5, 100); h.state().moveResize(5, 150); const count = h.sizes.length;
  h.snapshot.scopeKey = 'replacement'; h.snapshot.width.value = 298; h.state().publish(); assert.equal(h.state().resize, null); assert.equal(h.sizes.length, count); assert.equal(h.snapshot.width.value, 298);
});
test('keyboard resize owns its axis, boundary keys and pixel step', () => {
  const h = harness(); assert.equal(h.state().resizeByKey('width', 'ArrowDown'), false); assert.equal(h.state().resizeByKey('width', 'ArrowRight'), true); assert.equal(h.snapshot.width.value, 308);
  h.state().resizeByKey('width', 'ArrowRight', 1); assert.equal(h.snapshot.width.value, 309); h.state().resizeByKey('width', 'End'); assert.equal(h.snapshot.width.value, 501); h.state().resizeByKey('width', 'Home'); assert.equal(h.snapshot.width.value, 298);
  h.state().resizeByKey('pages', 'Home'); assert.equal(h.snapshot.pagesHeight.value, 33);
});
test('opening Find retires pointer/rename state and delegates focus without sharing its query', () => {
  const h = harness(); h.state().patchUi({ query: 'layer filter' }); h.state().beginRename('a'); h.state().beginResize('width', 1, 100); h.state().moveResize(1, 140); h.state().openFind(null);
  assert.equal(h.snapshot.width.value, 298); assert.equal(h.state().rename, null); assert.equal(h.state().resize, null); assert.equal(h.state().ui.query, 'layer filter'); assert.equal(h.calls.at(-1).type, 'find');
});
test('page hover avoids layout and snapshots, quick release can start and finish a reorder in one event', () => {
  const h = harness();
  const snapshot = h.engine.snapshot;
  let reads = 0, layouts = 0;
  h.engine.snapshot = () => { reads++; return snapshot(); };
  const measure = () => { layouts++; return rows; };
  for (let y = 0; y < 150; y++) {
    assert.equal(h.state().moveReorder(1, 10, y, measure), false);
    assert.equal(h.state().moveResize(1, y), false);
  }
  assert.equal(reads, 0);
  assert.equal(layouts, 0);
  h.state().beginReorder('a', 1, 10, 10);
  h.state().moveReorder(2, 10, 85, measure);
  h.state().moveReorder(1, 10, 12, measure);
  assert.equal(layouts, 0);
  h.state().moveReorder(1, 10, 85, measure);
  assert.equal(layouts, 1);
  const preview = h.state().reorder;
  h.state().moveReorder(1, 10, 86, measure);
  assert.equal(h.state().reorder, preview);
  assert.equal(h.state().finishReorder(1), true);
  assert.deepEqual(h.calls, [{ type: 'reorder-page', pageId: 'a', targetIndex: 2 }]);
});
test('releasing over the original page suppresses the click without creating an empty edit', () => {
  const h = harness();
  h.state().beginReorder('b', 1, 10, 40);
  h.state().moveReorder(1, 10, 90, rows);
  h.state().moveReorder(1, 10, 40, rows);
  assert.equal(h.state().finishReorder(1), true);
  assert.equal(h.state().consumeClick('b'), true);
  assert.deepEqual(h.calls, []);
});
test('sidebar sizes use the final pointer coordinate even with no move, while Escape always rolls back', () => {
  const h = harness();
  h.state().beginResize('width', 1, 100);
  h.state().finishResize(1, false, 172);
  assert.equal(h.snapshot.width.value, 370);
  h.state().beginResize('pages', 2, 100);
  h.state().moveResize(2, 120);
  h.state().finishResize(2, false, 190);
  assert.equal(h.snapshot.pagesHeight.value, 270);
  h.state().beginResize('pages', 3, 100);
  h.state().finishResize(3, true, 200);
  assert.equal(h.snapshot.pagesHeight.value, 270);
  assert.deepEqual(h.sizes.map(size => size.phase), ['commit','preview','commit','cancel']);
});

test('adding a page from the collapsed header expands only on success and renames a visible row', async () => {
  const h = harness({}, { pagesExpanded: false });
  h.state().beginRename('a');
  assert.equal(h.state().rename, null, 'a hidden page cannot own a rename');
  h.engine.execute = () => false;
  assert.equal(await h.state().run({ type: 'create-page' }), false);
  assert.equal(h.state().ui.pagesExpanded, false);
  h.engine.execute = () => {
    h.snapshot.pages.push(page('new', 'Page 4'));
    h.snapshot.activePageId = 'new';
    return 'new';
  };
  assert.equal(await h.state().run({ type: 'create-page' }), true);
  assert.equal(h.state().ui.pagesExpanded, true);
  assert.equal(h.state().rename?.pageId, 'new');
  assert.equal(h.state().focus.target, 'rename');
  assert.equal(h.state().focus.pageId, 'new');
  h.state().patchUi({ pagesExpanded: false });
  h.state().patchUi({ pagesExpanded: true });
  assert.equal(h.state().rename, null);
});

test('dragging the Pages split above its header remains recoverable with pointer and keyboard', () => {
  const h = harness();
  assert.equal(h.state().beginResize('pages', 7, 100), true);
  h.state().finishResize(7, false, -250);
  assert.equal(h.snapshot.pagesHeight.value, 33);
  h.state().patchUi({ pagesExpanded: false });
  h.state().patchUi({ pagesExpanded: true });
  assert.equal(h.state().resizeByKey('pages', 'ArrowDown'), true);
  assert.equal(h.snapshot.pagesHeight.value, 43);
  h.state().beginResize('pages', 8, 100);
  h.state().finishResize(8, false, 237);
  assert.equal(h.snapshot.pagesHeight.value, 180);
});
