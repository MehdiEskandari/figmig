import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createSharingReactAdapter } from './viewer-app/sharing-react-adapter.js';
import { createClipboardTextController } from './viewer-app/clipboard-text-controller.js';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/sharing/store';export * from './src/features/sharing/policy';export {SharingDialog} from './src/components/organisms/SharingDialog';export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic', banner: { js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` } });
const { createSharingStore, sharingStore, visibleSharingProjects, SharingDialog, createElement, renderToStaticMarkup } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const tick = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
function harness(store = createSharingStore()) {
  const context = { scopeKey: 'actor:document:branch', pageId: 'page', permissionKey: 'owner', available: true, prototype: false, documentId: 'doc', workspaceId: 'workspace', projectId: '', canInvite: true, canReview: true, canManagePublic: true }, calls = [];
  const snapshot = { fileName: '<unsafe>', identity: { name: '<Owner>', avatar: '', userId: 'me', prototypeName: 'Owner' }, role: 'owner', links: { main: 'local/#page=a', dev: 'local/#mode=dev', prototype: 'local/#mode=prototype', embed: '<iframe src="example" />' } };
  const engine = { context: () => context, snapshot: () => snapshot, beforeOpen() {}, loadMembers: async () => [{ id: 'other', name: 'Other', email: 'other@example.test', role: 'viewer' }], loadRequests: async () => [{ id: 'request', name: 'Viewer', email: 'viewer@example.test', avatar: '', status: 'pending' }], loadPublic: async () => ({ enabled: true, tokens: [] }), loadProjects: async () => ({ role: 'editor', projects: [{ id: 'project', name: 'Target', parent: 'Workspace', starred: true, drafts: false }] }), invite: async email => email, updateMember: async () => {}, decideRequest: async () => {}, savePublic: async () => {}, move: async () => {}, deleteComment: async () => {}, copy: async () => true, requestsChanged: count => calls.push(['count', count]), markCommentPromptSeen() {}, hint: value => calls.push(['hint', value]), focusTrigger: () => calls.push(['focus']) };
  store.getState().connect(engine);
  return { store, state: () => store.getState(), context, snapshot, engine, calls, open: async options => { store.getState().show(options); await tick(); } };
}
test('closed publication is cheap and edit-request badge data has an independent background lifecycle', async () => {
  const h = harness(); let reads = 0; h.engine.snapshot = () => { reads++; return h.snapshot; };
  h.state().publish(); assert.equal(reads, 0); await h.state().refreshRequests(); assert.equal(h.state().requests.length, 1); assert.equal(h.state().open, false); assert.deepEqual(h.calls.at(-1), ['count', 1]);
  await h.open(); assert.equal(reads, 1); h.state().setDraft('keep@example.test'); h.state().close(); await h.state().refreshRequests(); assert.equal(h.state().draft, 'keep@example.test');
  h.context.scopeKey = 'new-actor'; h.state().publish(); assert.equal(h.state().draft, ''); assert.equal(h.state().requests.length, 0); assert.deepEqual(h.calls.at(-1), ['count', 0]); assert.equal(reads, 1);
});
test('unavailable and same-scope reads stay silent while scope retirement safely republishes a reentrant badge', async () => {
  const h = harness(); let publications = 0, resets = 0;
  h.store.subscribe(() => publications++);
  h.engine.requestsChanged = count => { if (count === 0) resets++; h.state().isOpen(); };
  for (let i = 0; i < 10; i++) { h.state().publish(); h.state().isOpen(); }
  assert.equal(publications, 0, 'Ordinary cheap context reads must not notify React');
  await h.state().refreshRequests(); assert.equal(h.state().requests.length, 1);
  h.context.available = false; h.state().publish(); assert.equal(resets, 1); assert.equal(h.state().context, null);
  const retiredPublications = publications;
  for (let i = 0; i < 10; i++) { h.state().publish(); h.state().isOpen(); }
  assert.equal(publications, retiredPublications); assert.equal(resets, 1);
  h.context.available = true; h.state().publish(); assert.equal(h.state().context.available, true);
  h.context.scopeKey = 'replacement'; h.state().publish(); assert.equal(resets, 2); assert.equal(h.state().context.scopeKey, 'replacement');
});
test('held invite closes and reopens without stale draft clearing, toast or busy cleanup', async () => {
  const h = harness(), held = deferred(); let op; h.engine.invite = (_email, value) => { op = value; return held.promise; }; await h.open(); h.state().setDraft('one@example.test'); const old = h.state().invite(); assert.equal(h.state().aclBusy, true); assert.equal(await h.state().invite(), false);
  h.state().close(); await h.open(); h.state().setDraft('new@example.test'); assert.equal(op.signal.aborted, true); held.resolve('Old'); assert.equal(await old, false); assert.equal(h.state().draft, 'new@example.test'); assert.equal(h.state().toast, ''); assert.equal(h.state().aclBusy, false);
});
test('page ABA and permission retirement reject old operations before they can repopulate shared data', async () => {
  const h = harness(), held = deferred(); h.engine.loadMembers = () => held.promise; h.state().show();
  h.context.pageId = 'other'; assert.equal(h.state().isOpen(), false); h.context.pageId = 'page'; h.state().show(); h.context.permissionKey = 'viewer'; h.context.canInvite = h.context.canReview = false; h.state().publish();
  held.resolve([{ id: 'old', role: 'editor' }]); await tick(); assert.equal(h.state().open, false); assert.equal(h.state().members.length, 0); assert.equal(await h.state().invite(), false);
});
test('ACL operations serialize and obsolete optimistic rollback cannot erase a newer session', async () => {
  const h = harness(), held = deferred(); await h.open(); h.engine.updateMember = () => held.promise;
  const old = h.state().updateMember('other', null); assert.equal(h.state().members.length, 0); assert.equal(await h.state().updateMember('other', 'editor'), false);
  h.state().close(); h.engine.loadMembers = async () => [{ id: 'new', name: 'New', email: '', role: 'editor' }]; await h.open(); held.reject(new Error('Old failure')); await old; assert.deepEqual(h.state().members.map(row => row.id), ['new']); assert.equal(h.state().toast, '');
});
test('audience changes stay captured during save and partial failure reloads canonical token state', async () => {
  const h = harness(), held = deferred(); await h.open(); h.state().showSettings(); h.state().setAudience('anyone'); let captures; h.engine.savePublic = (...args) => { captures = args; return held.promise; };
  const pending = h.state().saveSettings(); h.state().setAudience('invited'); assert.equal(h.state().audience, 'anyone'); assert.equal(captures[0], 'anyone'); h.engine.loadPublic = async () => ({ enabled: true, tokens: [{ id: 'partial', role: 'viewer', revoked: false }] }); held.reject(new Error('Partial failure')); assert.equal(await pending, false); assert.equal(h.state().tokens[0].id, 'partial'); assert.equal(h.state().publicBusy, false); assert.equal(h.state().view, 'settings'); assert.match(h.state().toast, /Could not/);
});
test('move filtering and destination authority preserve drafts/current/archive policy without accepting a forged selection', async () => {
  const h = harness(); await h.open(); h.state().showMove(); await tick(); h.state().selectProject('forged'); assert.equal(h.state().projectId, 'project'); h.state().setMoveQuery('missing'); assert.equal(h.state().projectId, ''); assert.equal(await h.state().submitMove(), false); h.state().setMoveQuery('target'); assert.equal(h.state().projectId, 'project');
  h.engine.move = async () => { h.context.projectId = 'project'; }; assert.equal(await h.state().submitMove(), true); assert.equal(h.state().view, 'main'); assert.equal(h.state().context.projectId, 'project');
  const rows = [{ id: 'current', name: 'Current', starred: true }, { id: 'next', name: 'Next', starred: false }]; assert.deepEqual(visibleSharingProjects(rows, { projectId: 'current', prototype: true }, '', 'starred'), []);
});
test('copy timers and delayed clipboard results retire without focusing or hinting into another document', async () => {
  const timers = [], h = harness(createSharingStore({ schedule: (fn, ms) => { const timer = { fn, ms }; timers.push(timer); return timer; }, cancel() {} })); h.context.prototype = true; await h.open(); assert.equal(await h.state().copy('main'), true); assert.equal(h.state().copyConfirmed, true); assert.equal(timers.at(-1).ms, 4000);
  h.state().close(); await h.open(); timers.at(-1).fn(); assert.equal(h.state().copyConfirmed, false);
  const held = deferred(); h.engine.copy = () => held.promise; const pending = h.state().copy('main'); const hints = h.calls.filter(row => row[0] === 'hint').length; h.context.scopeKey = 'replacement'; h.state().publish(); held.resolve(true); assert.equal(await pending, false); assert.equal(h.calls.filter(row => row[0] === 'hint').length, hints); assert.equal(h.state().focus, null);
});
test('copy feedback retires across view changes and cannot clear a newer copy or focus after an unpublished scope change', async () => {
  const timers = [], h = harness(createSharingStore({ schedule: fn => { timers.push(fn); return fn; }, cancel() {} })); h.context.prototype = true; await h.open();
  await h.state().copy('main'); const first = timers.at(-1); h.state().showEmbed(); assert.equal(h.state().copyConfirmed, false);
  h.state().showMain(); await h.state().copy('main'); const current = timers.at(-1), focus = h.state().focus;
  first(); assert.equal(h.state().copyConfirmed, true); assert.equal(h.state().focus, focus);
  h.context.pageId = 'other'; current(); assert.equal(h.state().focus, focus, 'The obsolete timer cannot request fresh focus');
  assert.equal(h.state().isOpen(), false); assert.equal(h.state().copyConfirmed, false);
});
test('held commands capture immutable scope even when a native port reuses a mutable context object', async () => {
  const h = harness(), held = deferred(); h.engine.invite = () => held.promise; await h.open(); h.state().setDraft('captured@example.test');
  const pending = h.state().invite(); h.context.scopeKey = 'replacement-without-render'; held.resolve('Old account');
  assert.equal(await pending, false); assert.equal(h.state().draft, 'captured@example.test'); assert.equal(h.state().toast, '');
  assert.equal(h.state().isOpen(), false); assert.equal(h.state().draft, '');
});
test('comment confirmation is single-shot and captures its own thread ID', async () => {
  const h = harness(), held = deferred(), ids = []; h.engine.deleteComment = (id, op) => { ids.push([id, op]); return held.promise; }; await h.open({ view: 'comment-delete', commentId: 'thread-a' });
  const pending = h.state().confirmDelete(); assert.equal(await h.state().confirmDelete(), false); h.state().close(); await h.open({ view: 'comment-delete', commentId: 'thread-b' }); held.resolve(); assert.equal(await pending, false); assert.equal(h.state().commentId, 'thread-b'); assert.equal(ids[0][1].signal.aborted, true);
});
test('delayed prototype copy focus cannot replace a newer control and its timer cannot focus an embed view', async () => {
  const origin = {}, other = {}, body = {}, timers = []; let activeElement = origin;
  const h = harness(createSharingStore({ focusEnvironment: () => ({ activeElement, body }), schedule: fn => { timers.push(fn); return fn; }, cancel() {} })); h.context.prototype = true; await h.open();
  const held = deferred(); h.engine.copy = () => held.promise; const pending = h.state().copy('main'); activeElement = other; held.resolve(true); await pending;
  assert.equal(h.state().canApplyFocus(h.state().focus.sequence), false, 'Completion still belongs to the initiating copy control');
  h.state().showEmbed(); const sequence = h.state().focus.sequence; timers.at(-1)(); assert.equal(h.state().view, 'embed'); assert.equal(h.state().focus.sequence, sequence);
});
test('leaving settings during save retires navigation and loading cleanup without changing a newer view', async () => {
  const h = harness(), held = deferred(); await h.open(); h.state().showSettings(); h.state().setAudience('anyone'); let op; h.engine.savePublic = (_audience, _role, _tokens, value) => { op = value; return held.promise; };
  const pending = h.state().saveSettings(); h.state().showEmbed(); assert.equal(op.signal.aborted, true); assert.equal(h.state().publicBusy, false); held.resolve(); assert.equal(await pending, false); assert.equal(h.state().view, 'embed'); assert.equal(h.state().toast, '');
});
test('React renders all six views as escaped Atomic controls and preserves prototype restrictions', async () => {
  const h = harness(sharingStore); await h.open(); h.state().setDraft('x@example.test'); sharingStore.getInitialState = sharingStore.getState;
  const html = () => renderToStaticMarkup(createElement(SharingDialog));
  assert.match(html(), /&lt;Owner&gt;/); assert.match(html(), /data-share-role-select="other"/); assert.ok(!html().includes('data-share-public-action'));
  assert.equal((html().match(/class="share-modal-row-trail"/g) || []).length, 2, 'Only Community and Embed navigate; native copy actions have no chevron');
  h.state().showSettings(); assert.match(html(), /Password-protected links aren’t available/); assert.match(html(), /<input(?=[^>]*value="editor")(?=[^>]*disabled)[^>]*>/);
  h.state().showEmbed(); assert.match(html(), /aria-modal="false"/); assert.match(html(), /&lt;iframe/); assert.ok(!html().includes('<iframe'));
  h.state().showMove(); await tick(); assert.match(html(), /data-share-move-project="project"/);
  h.state().show({ view: 'comment-delete', commentId: 'thread' }); assert.match(html(), /Deleting this comment/);
  h.context.prototype = true; h.state().publish(); await h.open({ view: 'comment-prompt' }); assert.match(html(), /prototype-comment-prompt/);
  h.state().showMain(); assert.match(html(), /Share this prototype/); assert.ok(!html().includes('data-share-invite-input')); assert.ok(!html().includes('data-share-role-select')); h.state().disconnect();
});

function adapterHarness({ copyText = async () => true } = {}) {
  const context = { scopeKey: 'actor:doc', pageId: 'page', permissionKey: 'owner', available: true, prototype: false, documentId: 'doc/a', workspaceId: 'workspace', projectId: '', canInvite: true, canReview: true, canManagePublic: true }, calls = [], controller = new AbortController(); let engine, fetcher = async () => ({ ok: true, status: 200, json: async () => ({}) });
  const ui = Object.fromEntries(['openSharing', 'openSharingEmbed', 'openSharingMove', 'closeSharing', 'publishSharing', 'isSharingOpen', 'refreshSharingRequests', 'getSharingPendingRequestCount'].map(key => [key, () => {}])); ui.connectSharing = value => { engine = value; };
  createSharingReactAdapter({ getContext: () => context, getSnapshot: () => ({ identity: { name: 'Owner', raw: { secret: true } }, links: {}, document: { private: true } }), apiFetch: (path, init) => { calls.push([path, init]); return fetcher(path, init); }, beforeOpen() {}, commitLocation: (...args) => calls.push(['location', ...args]), deleteComment: async () => {}, copyText, requestsChanged() {}, markCommentPromptSeen() {}, hint() {}, focusTrigger() {}, editorUi: ui });
  const op = { context: { ...context }, signal: controller.signal, isCurrent: () => !controller.signal.aborted };
  return { context, calls, engine, op, controller, fetch: value => { fetcher = value; } };
}
const response = (value, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => value });
test('native clipboard fallback cannot write or steal focus after Sharing scope or operation retires', async () => {
  for (const retire of [h => { h.context.scopeKey = 'other-document'; }, h => h.controller.abort()]) {
    const held = deferred(); let fallback = 0, writes = 0;
    const clipboard = createClipboardTextController({ navigatorApi: { clipboard: { writeText: () => { writes++; return held.promise; } } }, ownerDocument: { createElement() { fallback++; throw new Error('Retired clipboard fallback'); } } });
    const h = adapterHarness({ copyText: clipboard.copyTextToClipboard });
    const pending = h.engine.copy('captured link', h.op); assert.equal(writes, 1);
    retire(h); held.reject(new Error('Clipboard provider rejected'));
    await assert.rejects(pending, { name: 'AbortError' }); assert.equal(fallback, 0);
  }
  const h = adapterHarness({ copyText: async (_value, op) => op.isCurrent() });
  assert.equal(await h.engine.copy('same scope', h.op), true);
});
test('native adapter validates current identity between account resolution and granting document access', async () => {
  const h = adapterHarness(), held = deferred(); h.fetch(() => held.promise); const pending = h.engine.invite('someone@example.test', h.op); h.context.scopeKey = 'other-actor'; held.resolve(response({ id: 'resolved' })); await assert.rejects(pending, { name: 'AbortError' }); assert.equal(h.calls.length, 1); assert.equal(h.calls[0][0], '/v1/users/resolve');
  assert.equal('document' in h.engine.snapshot(), false); assert.equal('raw' in h.engine.snapshot().identity, false);
});
test('public settings use canonical token IDs and stop sequential requests after permission retirement', async () => {
  const h = adapterHarness(); h.fetch(async (path, init) => { if (path.includes('feature-flags')) return response({ flags: { public_share: true } }); if (!init.method) return response({ tokens: [{ id: 'real', role: 'editor' }, { id: 'second', role: 'editor' }] }); h.context.permissionKey = 'viewer'; h.context.canManagePublic = false; return response({}, 204); });
  await assert.rejects(h.engine.savePublic('invited', 'viewer', [{ id: 'forged' }], h.op), { name: 'AbortError' });
  assert.deepEqual(h.calls.filter(([, init]) => init.method === 'DELETE').map(([path]) => path), ['/v1/documents/doc%2Fa/share-tokens/real']); assert.ok(!h.calls.some(([path]) => path.includes('forged')));
});
test('native move captures saved IDs, rejects unknown destinations and fences location commit after response', async () => {
  const h = adapterHarness(), held = deferred(); h.fetch(async path => path.endsWith('/projects') ? response({ projects: [{ id: 'target', name: 'Target' }, { id: 'archived', archived: true }] }) : path.startsWith('/v1/workspaces/') ? response({ your_role: 'editor' }) : held.promise);
  const projects = await h.engine.loadProjects(h.op); assert.deepEqual(projects.projects.map(row => row.id), ['target']); await assert.rejects(h.engine.move({ id: 'forged' }, h.op));
  const pending = h.engine.move(projects.projects[0], h.op); h.context.pageId = 'different'; held.resolve(response({ project_id: 'target' })); await assert.rejects(pending, { name: 'AbortError' }); assert.ok(!h.calls.some(([kind]) => kind === 'location'));
});

test('prototype access reflects the current role and only advertises confirmed public links', async () => {
  const h = harness(sharingStore);
  h.context.prototype = true;
  h.snapshot.role = 'editor';
  h.engine.loadPublic = async () => ({ enabled: false, tokens: [] });
  sharingStore.getInitialState = sharingStore.getState;
  const html = () => renderToStaticMarkup(createElement(SharingDialog));
  try {
    await h.open();
    assert.match(html(), />Only invited people</);
    assert.match(html(), /class="share-modal-user-role">editor</);
    assert.doesNotMatch(html(), />Anyone</);
    h.engine.loadPublic = async () => ({ enabled: true, tokens: [{ id: 'active', role: 'viewer', revoked: false }] });
    await h.state().refreshPublic();
    assert.match(html(), />Anyone</);
    h.engine.loadPublic = async () => { throw new Error('Flags unavailable'); };
    const pending = h.state().refreshPublic();
    assert.doesNotMatch(html(), />Anyone</);
    await pending;
    assert.doesNotMatch(html(), />Anyone</);
    assert.equal(h.state().publicEnabled, false);
  } finally { h.state().disconnect(); }
});

test('missing, disabled and non-boolean public flags never authorize public-link mutations', async () => {
  for (const flag of [undefined, false, 'true', 1]) {
    const h = adapterHarness();
    h.fetch(async () => response({ flags: { public_share: flag } }));
    assert.deepEqual(await h.engine.loadPublic(h.op), { enabled: false, tokens: [] });
    await assert.rejects(h.engine.savePublic('anyone', 'viewer', [], h.op), /unavailable/);
    assert.ok(h.calls.every(([path]) => path === '/v1/me/feature-flags'));
  }
});
