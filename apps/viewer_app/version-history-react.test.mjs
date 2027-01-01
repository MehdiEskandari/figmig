import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ entryPoints: [fileURLToPath(new URL('./src/features/version-history/store.ts', import.meta.url))], bundle: true, write: false, platform: 'node', format: 'esm' });
const { createVersionHistoryStore } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const row = (id, kind = 'named', extra = {}) => ({ id, kind, title: id, description: `Description ${id}`, displayTitle: id, displayMeta: kind === 'current' ? '' : 'Today · You', serverOwned: false, ...extra });
function harness(overrides = {}) {
  const snapshot = { scopeKey: 'actor:file:main', open: true, selectedId: 'current', previewEntryId: '', mutationBusy: false, entries: [row('current', 'current'), row('version-a'), row('server-a', 'named', { serverOwned: true }), row('autosave-a', 'autosave')], localAutosaveCount: 1, ...overrides };
  const store = createVersionHistoryStore(), calls = [];
  let operations = 0;
  const engine = {
    snapshot: () => snapshot,
    open: options => { calls.push(['open', options]); snapshot.open = true; },
    close: options => { calls.push(['close', options]); if (snapshot.previewEntryId) { snapshot.selectedId = 'current'; snapshot.previewEntryId = ''; } else snapshot.open = false; },
    preview: id => { calls.push(['preview', id]); snapshot.selectedId = id; snapshot.previewEntryId = id === 'current' ? '' : id; return true; },
    runAction: async (action, id) => { calls.push(['action', action, id]); if (action === 'name') store.getState().openDialog('edit', id); },
    save: async request => { calls.push(['save', request]); return true; },
    createOperationId: () => `operation-${++operations}`,
    showHint: (message, duration) => calls.push(['hint', message, duration]),
  };
  store.getState().connect(engine);
  return { store, state: () => store.getState(), snapshot, engine, calls };
}
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
test('unconnected history controls cannot open drafts or run commands', async () => {
  const store = createVersionHistoryStore(); store.getState().addVersion(); store.getState().openDialog(); store.getState().toggleFilterMenu();
  assert.equal(await store.getState().saveDialog(), false); assert.equal(store.getState().dialog, null); assert.equal(store.getState().menu, '');
});
test('history snapshot copies only metadata, freezes rows and skips unchanged publication', () => {
  const h = harness(); h.snapshot.entries[1].snapshot = { hugeDocument: true };
  assert.equal('snapshot' in h.state().snapshot.entries[1], false); assert.equal(Object.isFrozen(h.state().snapshot.entries[1]), true);
  h.snapshot.entries[1].title = 'Changed'; assert.equal(h.state().snapshot.entries[1].title, 'version-a'); h.state().publish();
  let changes = 0; h.store.subscribe(() => changes++); for (let i = 0; i < 20; i++) h.state().publish(); assert.equal(changes, 0);
});
test('add shortcut opens the authoritative history session before creating its draft', () => {
  const h = harness({ open: false }); h.state().addVersion();
  assert.equal(h.snapshot.open, true); assert.equal(h.calls[0][0], 'open'); assert.equal(h.state().dialog.operationId, 'operation-1'); assert.equal(h.state().focus.target, 'dialog-title');
});
test('Close restores Current first and exits only when the engine ends the preview session', () => {
  const h = harness(); h.state().select('version-a'); h.state().openDialog(); h.state().closeHistory();
  assert.equal(h.state().snapshot.open, true); assert.equal(h.state().snapshot.selectedId, 'current'); assert.equal(h.state().dialog, null); assert.equal(h.state().focus.target, 'close');
  h.state().closeHistory(); assert.equal(h.state().snapshot.open, false);
});
test('row preview uses an explicit valid id and restores keyboard row focus', () => {
  const h = harness(); h.state().select('missing', true); assert.deepEqual(h.calls, []);
  h.state().select('version-a', true); assert.deepEqual(h.calls, [['preview', 'version-a']]);
  assert.equal(h.state().focus.target, 'row'); assert.equal(h.state().focus.id, 'version-a'); assert.equal(h.state().snapshot.previewEntryId, 'version-a');
});
test('row menu previews its row before opening and disabled delete is skipped by keyboard', () => {
  const h = harness(); h.state().openRowMenu('current'); assert.equal(h.state().menu, '');
  h.state().openRowMenu('server-a'); assert.equal(h.state().rowMenuId, 'server-a'); assert.equal(h.state().snapshot.selectedId, 'server-a');
  h.state().navigateMenu('End'); assert.equal(h.state().menuIndex, 4); h.state().navigateMenu('ArrowUp'); assert.equal(h.state().menuIndex, 2);
  h.state().navigateMenu('Home'); h.state().navigateMenu('ArrowUp'); assert.equal(h.state().menuIndex, 4);
  h.state().closeMenus(true); assert.equal(h.state().focus.target, 'row-trigger'); assert.equal(h.state().focus.id, 'server-a');
});
test('failed preview cannot open a row menu or replace the engine selection', () => {
  const h = harness(); h.engine.preview = () => false; h.state().openRowMenu('version-a');
  assert.equal(h.state().menu, ''); assert.equal(h.state().snapshot.selectedId, 'current');
});
test('stale row events cannot preview same-named entries in a replacement scope', () => {
  for (const command of ['select', 'openRowMenu']) {
    const h = harness(); h.snapshot.scopeKey = 'new-actor:new-file'; h.state()[command]('version-a');
    assert.deepEqual(h.calls, []); assert.equal(h.state().menu, ''); assert.equal(h.state().snapshot.selectedId, 'current');
  }
});
test('filter controls change UI only and retain the existing Only yours indicator semantics', () => {
  const h = harness(); h.state().toggleFilterMenu(); h.state().navigateMenu('ArrowUp'); assert.equal(h.state().menuIndex, 2);
  h.state().chooseFilter('yours'); assert.equal(h.state().filter, 'yours'); assert.equal(h.state().snapshot.entries.length, 4); assert.equal(h.state().focus.target, 'filter-trigger');
  h.state().toggleFilterMenu(); h.state().chooseFilter('autosaves'); assert.equal(h.state().showAutosaves, false);
  h.state().toggleAutosaves(); assert.equal(h.state().autosavesExpanded, false); assert.deepEqual(h.calls, []);
});
test('Show older keeps the original local history threshold and bounded increments', () => {
  const h = harness({ localAutosaveCount: 31 }); h.state().showOlder(); assert.equal(h.state().visibleAutosaveLimit, 60);
  h.state().showOlder(); assert.match(h.calls.at(-1)[1], /No older local versions/);
});
test('named drafts prefill metadata while autosave naming starts with empty fields', () => {
  const h = harness(); h.state().openDialog('edit', 'version-a'); assert.equal(h.state().dialog.title, 'version-a'); assert.equal(h.state().dialog.description, 'Description version-a');
  h.state().openDialog('edit', 'autosave-a'); assert.equal(h.state().dialog.title, ''); assert.equal(h.state().dialog.operationId, '');
  h.state().closeDialog({ focusAdd: true }); assert.equal(h.state().dialog, null); assert.equal(h.state().focus.target, 'add');
});
test('draft limits, whitespace validation and authoritative busy state prevent invalid saves', async () => {
  const h = harness(); h.state().openDialog(); h.state().editDraft('title', '   '); assert.equal(await h.state().saveDialog(), false);
  h.state().editDraft('title', 'a'.repeat(150)); h.state().editDraft('description', 'b'.repeat(1200));
  assert.equal(h.state().dialog.title.length, 120); assert.equal(h.state().dialog.description.length, 1000);
  h.snapshot.mutationBusy = true; assert.equal(await h.state().saveDialog(), false); assert.deepEqual(h.calls, []);
});
test('saving captures an immutable trimmed request and dispatches at most once while pending', async () => {
  const h = harness(), gate = deferred(), requests = []; h.engine.save = request => { requests.push(request); return gate.promise; };
  h.state().openDialog(); h.state().editDraft('title', ' Title '); h.state().editDraft('description', ' Notes ');
  const pending = h.state().saveDialog(); assert.equal(await h.state().saveDialog(), false); h.state().editDraft('title', 'Later edit');
  assert.equal(requests.length, 1); assert.equal(Object.isFrozen(requests[0]), true); assert.equal(requests[0].title, 'Title'); assert.equal(requests[0].description, 'Notes');
  gate.resolve(true); assert.equal(await pending, true); assert.equal(h.state().dialog, null); assert.equal(h.state().focus.target, 'add');
});
test('conflict and failure retain the draft and operation id for a safe retry', async () => {
  const h = harness(); h.state().openDialog(); h.state().editDraft('title', 'Retry'); const operationId = h.state().dialog.operationId;
  h.engine.save = async () => false; assert.equal(await h.state().saveDialog(), false); assert.equal(h.state().dialog.operationId, operationId); assert.equal(h.state().dialog.saving, false);
  h.engine.save = async () => { throw new Error('offline'); }; assert.equal(await h.state().saveDialog(), false); assert.equal(h.state().dialog.title, 'Retry'); assert.match(h.calls.at(-1)[1], /Could not update version history/);
});
test('late completion cannot close or alter a replacement dialog', async () => {
  const h = harness(), gate = deferred(); h.engine.save = () => gate.promise;
  h.state().openDialog(); h.state().editDraft('title', 'Old'); const pending = h.state().saveDialog();
  h.state().closeDialog(); h.state().openDialog(); h.state().editDraft('title', 'New'); const generation = h.state().dialog.generation;
  gate.resolve(true); assert.equal(await pending, false); assert.equal(h.state().dialog.title, 'New'); assert.equal(h.state().dialog.generation, generation); assert.equal(h.state().dialog.saving, false);
});
test('scope replacement invalidates pending saves and closes stale row menus and drafts', async () => {
  const h = harness(), gate = deferred(); h.engine.save = () => gate.promise;
  h.state().openDialog(); h.state().editDraft('title', 'Old'); const pending = h.state().saveDialog();
  h.snapshot.scopeKey = 'actor:file:branch'; h.state().publish(); assert.equal(h.state().dialog, null);
  h.state().openDialog(); h.state().editDraft('title', 'Branch'); gate.resolve(true);
  assert.equal(await pending, false); assert.equal(h.state().dialog.title, 'Branch');
  h.state().closeDialog(); h.state().openRowMenu('version-a'); h.snapshot.scopeKey = 'replacement'; h.state().publish(); assert.equal(h.state().menu, '');
});
test('closed history and removed rows retire their open UI', () => {
  const h = harness(); h.state().openRowMenu('version-a'); h.snapshot.entries = h.snapshot.entries.filter(row => row.id !== 'version-a'); h.state().publish(); assert.equal(h.state().menu, '');
  h.state().openDialog(); h.snapshot.open = false; h.state().publish(); assert.equal(h.state().dialog, null);
});
test('actions validate the latest row and scope, close menus and pass an explicit entry id', async () => {
  const h = harness(); h.state().openRowMenu('server-a'); await h.state().runAction('delete'); assert.equal(h.state().menu, 'row');
  await h.state().runAction('invalid'); assert.equal(h.state().menu, 'row');
  await h.state().runAction('name'); assert.equal(h.state().menu, ''); assert.deepEqual(h.calls.at(-1), ['action', 'name', 'server-a']); assert.equal(h.state().dialog.entryId, 'server-a');
  h.state().closeDialog(); h.state().openRowMenu('version-a'); h.snapshot.scopeKey = 'replaced'; await h.state().runAction('restore'); assert.equal(h.calls.filter(call => call[0] === 'action').length, 1);
});
test('reconnect ignores old pending failures and uses only the replacement engine', async () => {
  const h = harness(), next = harness(), gate = deferred(); h.engine.save = () => gate.promise;
  h.state().openDialog(); h.state().editDraft('title', 'Old'); const pending = h.state().saveDialog();
  h.state().connect(next.engine); gate.reject(new Error('late')); assert.equal(await pending, false); assert.deepEqual(h.calls, []); assert.equal(h.state().dialog, null);
  h.state().openRowMenu('version-a'); await h.state().runAction('duplicate'); assert.deepEqual(next.calls.at(-1), ['action', 'duplicate', 'version-a']);
});
