import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ entryPoints: [fileURLToPath(new URL('./src/features/branching/store.ts', import.meta.url))], bundle: true, write: false, platform: 'node', format: 'esm' });
const { createBranchingStore } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const row = (id, extra = {}) => ({ id, name: id, status: 'active', serverOwned: false, displayMeta: 'Updated today · You', reviewStatus: 'draft', ...extra });
const review = (branchId, extra = {}) => ({ branchId, ready: true, changedCount: 2, localConflicts: [], changes: [], reviewers: [], reviewersLoaded: true, reviewersLoading: false, reviewersError: '', reviewRequestBusy: false, ...extra });
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
function harness(extra = {}) {
  const store = createBranchingStore(), calls = [], hints = [], contexts = [];
  const snapshot = { scopeKey: 'actor:file', activeBranchId: '', mainFileName: 'Main file', loading: false, applying: false,
    records: [row('local'), row('server', { serverOwned: true }), row('archived', { status: 'archived' }), row('merged', { status: 'merged' })], review: null, ...extra };
  const reviews = { local: review('local'), server: review('server', { reviewers: [{ id: 'reviewer-a', displayName: 'Alex', email: 'alex@example.test', role: 'editor', selected: false }] }) };
  const engine = {
    snapshot: id => ({ ...snapshot, review: id ? reviews[id] || null : null }), closeOtherMenus: () => calls.push({ type: 'close-other' }),
    execute: async (command, context) => { calls.push(command); contexts.push(context); return true; },
    showHint: (message, duration) => hints.push({ message, duration }),
  };
  store.getState().connect(engine);
  return { store, state: () => store.getState(), snapshot, reviews, engine, calls, hints, contexts };
}
const flush = () => new Promise(resolve => setImmediate(resolve));
test('unconnected branching cannot open or execute commands', async () => {
  const store = createBranchingStore(); store.getState().open({ view: 'create' });
  assert.equal(store.getState().view, 'closed'); assert.equal(await store.getState().run({ type: 'create', name: 'Test' }), false);
});
test('branch publication exposes immutable metadata without document replicas', () => {
  const h = harness(); h.snapshot.records[0].snapshot = { nodes: ['large replica'] }; h.state().publish();
  assert.equal('snapshot' in h.state().snapshot.records[0], false); assert.equal(Object.isFrozen(h.state().snapshot.records[0]), true);
  h.snapshot.records[0].name = 'Changed'; assert.equal(h.state().snapshot.records[0].name, 'local'); h.state().publish();
  let updates = 0; h.store.subscribe(() => updates++); for (let i = 0; i < 10; i++) h.state().publish(); assert.equal(updates, 0);
});
test('opening manager loads authoritative records, while active branches block Create', async () => {
  const h = harness(); h.state().open({ view: 'manage' }); await flush(); assert.equal(h.calls.at(-1).type, 'load');
  h.snapshot.activeBranchId = 'local'; h.state().open({ view: 'create' }); assert.equal(h.state().view, 'manage'); assert.match(h.hints.at(-1).message, /main file/);
  h.state().open({ view: 'review', branchId: 'local', operation: 'update' }); assert.equal(h.state().view, 'manage');
});
test('tab and row-menu roving keyboard state uses eligible native rows', async () => {
  const h = harness(); h.state().open({ view: 'manage' }); await flush();
  h.state().toggleRowMenu('archived'); assert.equal(h.state().rowMenuId, '');
  h.state().toggleRowMenu('local'); h.state().navigateMenu('ArrowUp'); assert.equal(h.state().menuIndex, 2);
  h.state().navigateMenu('ArrowDown'); assert.equal(h.state().menuIndex, 0); h.state().navigateMenu('End'); assert.equal(h.state().menuIndex, 2);
  h.state().closeRowMenu(true); assert.equal(h.state().focus.target, 'row-trigger'); assert.equal(h.state().focus.id, 'local');
  h.state().navigateTab('ArrowLeft'); assert.equal(h.state().tab, 'yours');
  h.state().toggleRowMenu('archived'); assert.equal(h.state().rowMenuId, 'archived'); h.state().navigateMenu('End'); assert.equal(h.state().menuIndex, 0);
  h.state().navigateTab('Home'); assert.equal(h.state().tab, 'active'); assert.equal(h.state().rowMenuId, '');
});
test('name validation trims requests, caps draft length and rejects unsupported targets', async () => {
  const h = harness(); h.state().open({ view: 'rename', branchId: 'missing' }); assert.equal(h.state().view, 'closed');
  h.state().open({ view: 'create' }); h.state().setName('   '); assert.equal(await h.state().submitName(), false);
  h.state().setName('a'.repeat(140)); assert.equal(h.state().name.length, 120);
  h.state().setName(' New branch '); assert.equal(await h.state().submitName(), true);
  assert.deepEqual(h.calls.at(-1), { type: 'create', name: 'New branch' }); assert.equal(Object.isFrozen(h.calls.at(-1)), true); assert.equal(h.state().view, 'closed');
});
test('rename keeps native prefill/Back behavior and success restores trigger focus', async () => {
  const h = harness(); h.state().open({ view: 'rename', branchId: 'local' }); assert.equal(h.state().name, 'local');
  h.state().back(); assert.equal(h.state().view, 'manage'); await flush();
  h.state().open({ view: 'rename', branchId: 'archived' }); h.state().setName('Renamed archived'); await h.state().submitName();
  assert.deepEqual(h.calls.at(-1), { type: 'rename', branchId: 'archived', name: 'Renamed archived' }); assert.equal(h.state().focus.target, 'return');
});
test('pending submissions dispatch once and retain drafts on failures', async () => {
  const h = harness(), gate = deferred(); h.engine.execute = (command, context) => { h.calls.push(command); h.contexts.push(context); return gate.promise; };
  h.state().open({ view: 'rename', branchId: 'local' }); h.state().setName('Retry'); const first = h.state().submitName();
  assert.equal(await h.state().submitName(), false); assert.deepEqual(h.state().pending, ['rename:local']);
  gate.reject(new Error('offline')); assert.equal(await first, false); assert.equal(h.state().name, 'Retry'); assert.equal(h.state().view, 'rename'); assert.deepEqual(h.state().pending, []); assert.match(h.hints.at(-1).message, /save the branch/);
});
test('closing a dialog lets issued writes finish without closing replacement UI', async () => {
  const h = harness(), gate = deferred(); h.engine.execute = (command, context) => { h.contexts.push(context); return gate.promise; };
  h.state().open({ view: 'rename', branchId: 'local' }); const first = h.state().submitName(); const context = h.contexts[0];
  h.state().close(); h.state().open({ view: 'create' }); h.state().setName('Replacement');
  assert.equal(context.isCurrent(), true); assert.equal(context.signal.aborted, false);
  gate.resolve(true); assert.equal(await first, false); assert.equal(h.state().view, 'create'); assert.equal(h.state().name, 'Replacement');
});
test('scope replacement aborts requests and retires commands even after switching back', async () => {
  const h = harness(), gate = deferred(); h.engine.execute = (command, context) => { h.contexts.push(context); return gate.promise; };
  h.state().open({ view: 'rename', branchId: 'local' }); const first = h.state().submitName(), context = h.contexts[0];
  h.snapshot.scopeKey = 'actor:other'; h.state().publish(); h.snapshot.scopeKey = 'actor:file'; h.state().publish();
  assert.equal(context.signal.aborted, true); assert.equal(context.isCurrent(), false); assert.equal(h.state().view, 'closed');
  h.state().open({ view: 'create' }); gate.resolve(true); assert.equal(await first, false); assert.equal(h.state().view, 'create'); assert.deepEqual(h.hints, []);
});
test('an unpublished scope change is detected before a stale UI event dispatches', async () => {
  const h = harness(); h.state().open({ view: 'rename', branchId: 'local' }); h.snapshot.scopeKey = 'replacement';
  assert.equal(await h.state().submitName(), false); assert.equal(h.calls.some(call => call.type === 'rename'), false); assert.equal(h.state().view, 'closed');
});
test('scope callback rejects stale domain publication before the store receives a new snapshot', async () => {
  const h = harness(), gate = deferred(); h.engine.execute = (command, context) => { h.contexts.push(context); return gate.promise; };
  h.state().open({ view: 'rename', branchId: 'local' }); const first = h.state().submitName(); h.snapshot.scopeKey = 'new-file';
  assert.equal(h.contexts[0].isCurrent(), false); gate.resolve(true); assert.equal(await first, false); assert.equal(h.state().view, 'closed');
});
test('reopening review aborts retired reads and starts a new request even if old transport ignores abort', async () => {
  const h = harness(), gates = []; h.engine.execute = (command, context) => { if (command.type !== 'prepare-review') return Promise.resolve(true); const gate = deferred(); gates.push(gate); h.contexts.push(context); return gate.promise; };
  h.state().open({ view: 'review', branchId: 'server' }); h.state().close(); h.state().open({ view: 'review', branchId: 'server' });
  assert.equal(gates.length, 2); assert.equal(h.contexts[0].signal.aborted, true); assert.equal(h.contexts[1].signal.aborted, false);
  gates[0].reject(new Error('late')); await flush(); assert.deepEqual(h.hints, []); assert.deepEqual(h.state().pending, ['prepare-review:server']);
  gates[1].resolve(true); await flush(); assert.deepEqual(h.state().pending, []);
});
test('local review stays engine-prepared and conflicts block merge without invented choices', async () => {
  const h = harness(); h.reviews.local.localConflicts = [{ collectionName: 'nodes', key: 'frame-a' }];
  h.state().open({ view: 'review', branchId: 'local' }); await flush(); assert.equal(h.calls.at(-1).type, 'prepare-review');
  assert.equal(await h.state().run({ type: 'merge', branchId: 'local' }), false);
  assert.equal(await h.state().run({ type: 'set-conflict-choice', branchId: 'local', pageId: 'frame-a', choice: 'main' }), false);
  h.reviews.local.localConflicts = []; assert.equal(await h.state().run({ type: 'merge', branchId: 'local' }), true); assert.equal(h.state().view, 'closed');
});
test('own completed merge can publish merged status before its promise resolves', async () => {
  const h = harness(); h.state().open({ view: 'review', branchId: 'local' }); await flush();
  h.engine.execute = async command => { h.snapshot.records.find(item => item.id === command.branchId).status = 'merged'; h.state().publish(); return true; };
  assert.equal(await h.state().run({ type: 'merge', branchId: 'local' }), true); assert.equal(h.state().view, 'closed');
});
test('server controls validate latest candidate/changes and lock review requests', async () => {
  const h = harness(); h.reviews.server.changes = [{ pageId: 'page-a', kind: 'modified', conflict: true, choice: null }];
  h.state().open({ view: 'review', branchId: 'server' }); await flush();
  assert.equal(await h.state().run({ type: 'merge', branchId: 'server' }), false);
  assert.equal(await h.state().run({ type: 'set-conflict-choice', branchId: 'server', pageId: 'missing', choice: 'main' }), false);
  assert.equal(await h.state().run({ type: 'set-reviewer', branchId: 'server', reviewerId: 'missing', selected: true }), false);
  assert.equal(await h.state().run({ type: 'request-review', branchId: 'server' }), false);
  assert.equal(await h.state().run({ type: 'set-reviewer', branchId: 'server', reviewerId: 'reviewer-a', selected: true }), true);
  h.reviews.server.reviewers[0].selected = true; h.reviews.server.changes[0].choice = 'main';
  assert.equal(await h.state().run({ type: 'request-review', branchId: 'server' }), true);
  h.snapshot.records.find(row => row.id === 'server').reviewStatus = 'in_review';
  assert.equal(await h.state().run({ type: 'set-reviewer', branchId: 'server', reviewerId: 'reviewer-a', selected: false }), false);
  assert.equal(await h.state().run({ type: 'request-review', branchId: 'server' }), false);
});
test('reviewer errors/loading and mutation state fail closed', async () => {
  const h = harness(); h.reviews.server.reviewers[0].selected = true; h.state().open({ view: 'review', branchId: 'server' }); await flush();
  for (const field of ['reviewersLoading', 'reviewersError', 'reviewRequestBusy']) {
    h.reviews.server[field] = field === 'reviewersError' ? 'offline' : true;
    assert.equal(await h.state().run({ type: 'request-review', branchId: 'server' }), false); h.reviews.server[field] = field === 'reviewersError' ? '' : false;
  }
  h.snapshot.applying = true; assert.equal(await h.state().run({ type: 'merge', branchId: 'server' }), false);
});
test('update mode excludes request-review and merge while accepting apply changes', async () => {
  const h = harness(); h.reviews.server.reviewers[0].selected = true; h.state().open({ view: 'review', branchId: 'server', operation: 'update' }); await flush();
  assert.equal(await h.state().run({ type: 'request-review', branchId: 'server' }), false); assert.equal(await h.state().run({ type: 'merge', branchId: 'server' }), false);
  assert.equal(await h.state().run({ type: 'update-from-main', branchId: 'server' }), true); assert.equal(h.state().view, 'closed');
});
test('archive/restore preserve manager tab transitions and merged rows cannot restore', async () => {
  const h = harness(); assert.equal(await h.state().run({ type: 'restore', branchId: 'merged' }), false);
  assert.equal(await h.state().run({ type: 'archive', branchId: 'local' }), true); assert.equal(h.state().view, 'manage'); assert.equal(h.state().tab, 'archived'); await flush();
  assert.equal(await h.state().run({ type: 'restore', branchId: 'archived' }), true); assert.equal(h.state().tab, 'active');
});
test('removed rows and externally retired reviews leave stale modal controls', async () => {
  const h = harness(); h.state().open({ view: 'review', branchId: 'local' }); await flush();
  h.snapshot.records[0].status = 'archived'; h.state().publish(); assert.equal(h.state().view, 'manage'); assert.equal(h.state().branchId, '');
  h.state().open({ view: 'rename', branchId: 'local' }); h.snapshot.records.shift(); h.state().publish(); assert.equal(h.state().view, 'manage');
});
test('reconnection cannot let previous completion alter the replacement interface', async () => {
  const h = harness(), next = harness(), gate = deferred(); h.engine.execute = () => gate.promise;
  h.state().open({ view: 'rename', branchId: 'local' }); const first = h.state().submitName(); h.state().connect(next.engine); h.state().open({ view: 'create' });
  gate.reject(new Error('late')); assert.equal(await first, false); assert.equal(h.state().view, 'create'); assert.deepEqual(h.hints, []); assert.deepEqual(h.state().pending, []);
});
test('row actions preserve a focus destination during pending or failed commands', async () => {
  const h = harness(), gate = deferred(); h.state().open({ view: 'manage' }); await flush();
  h.engine.execute = () => gate.promise; h.state().toggleRowMenu('local'); const action = h.state().run({ type: 'copy-link', branchId: 'local' });
  assert.equal(h.state().rowMenuId, ''); assert.equal(h.state().focus.target, 'row-trigger'); assert.equal(h.state().focus.id, 'local');
  gate.reject(new Error('clipboard unavailable')); assert.equal(await action, false); assert.equal(h.state().view, 'manage'); assert.equal(h.state().focus.target, 'row-trigger');
});
test('conflicting server lifecycle writes and selection changes cannot overlap', async () => {
  for (const [first, second] of [['merge', 'request-review'], ['request-review', 'merge']]) {
    const h = harness(), gate = deferred(); h.reviews.server.reviewers[0].selected = true;
    h.state().open({ view: 'review', branchId: 'server' }); await flush(); h.engine.execute = () => gate.promise;
    const action = h.state().run({ type: first, branchId: 'server' });
    assert.equal(await h.state().run({ type: second, branchId: 'server' }), false);
    assert.equal(await h.state().run({ type: 'set-reviewer', branchId: 'server', reviewerId: 'reviewer-a', selected: false }), false);
    gate.resolve(false); assert.equal(await action, false); assert.equal(h.state().view, 'review');
  }
});
test('row-menu roving focus skips actions locked by an outstanding branch mutation', async () => {
  const h = harness(), gate = deferred(); h.engine.execute = command => command.type === 'rename' ? gate.promise : Promise.resolve(true);
  h.state().open({ view: 'rename', branchId: 'local' }); const rename = h.state().submitName();
  h.state().close(); h.state().open({ view: 'manage' }); await flush(); h.state().toggleRowMenu('local');
  h.state().navigateMenu('End'); assert.equal(h.state().menuIndex, 0); h.state().navigateMenu('ArrowDown'); assert.equal(h.state().menuIndex, 0);
  h.state().focusMenuItem(1); assert.equal(h.state().menuIndex, 0);
  gate.resolve(true); await rename;
});
