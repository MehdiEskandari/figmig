import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/sharing/sharing-store'; export * from './src/features/sharing/sharing-api';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm', target: 'es2022' });
const { createSharingStore, createSharingApi, safeInviteUrl, parseInviteEmails } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const workspace = { kind: 'workspace', workspaceId: 'ws', workspaceName: 'Team', canManage: true };
const project = { ...workspace, kind: 'project', projectId: 'project', projectUrl: 'https://example.test/files/#project/project' };
const member = { user_id: 'member', email: 'member@example.test', display_name: 'Member', role: 'editor' };
const url = `https://example.test/files/#invite=fmwi_${'A'.repeat(43)}`;
const link = { id: 'link', role: 'editor', enabled: true, shareUrl: url };
const defaults = { load: async () => ({ members: [], links: [] }), invite: async (_, email) => ({ email, kind: 'member', message: 'Added' }), createLink: async () => link, disableLinks: async () => {}, changeMember: async () => {}, copy: async () => {}, confirmReset: async () => true };
const deferred = () => { let resolve, reject; const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; }); return { promise, resolve, reject }; };

test('invite parsing deduplicates addresses and rejects malformed input before any request', () => {
  assert.deepEqual(parseInviteEmails('A@example.test; b@example.test, a@example.test'), ['a@example.test', 'b@example.test']);
  assert.throws(() => parseInviteEmails(''), /Add an email/); assert.throws(() => parseInviteEmails('Name or group'), /valid email/);
  for (const bad of ['javascript:alert(1)', url.replace('#invite=', '?invite='), url.replace('/files/', '/other/'), url.replace('https://', 'https://user:pass@'), `${url}&token=extra`, url.replace('#', '?debug=1#')]) assert.equal(safeInviteUrl(bad, 'https://example.test'), '');
  assert.equal(safeInviteUrl(url, 'https://example.test'), url);
});

test('sharing API uses scoped endpoints and never reconstructs or lists an invite secret', async () => {
  const calls = []; const responses = [{ links: [{ id: 'link', role: 'editor', enabled: true, share_url: url }] }, { id: 'new', role: 'editor', token: 'raw', share_url: null }, { kind: 'pending', accept_token: 'raw', accept_url: null }, { members: [member] }];
  const api = createSharingApi(async (path, init) => { calls.push({ path, init }); return Response.json(responses.shift()); }, 'https://example.test');
  assert.equal((await api.load(workspace)).links[0].shareUrl, '');
  assert.equal((await api.createLink(workspace, 'editor')).shareUrl, '');
  const invite = await api.invite(workspace, 'new@example.test', 'viewer'); assert.equal(invite.kind, 'pending'); assert.equal(invite.url, '');
  assert.deepEqual((await api.load(project)).members, [member]);
  assert.deepEqual(calls.map(c => c.path), ['/v1/workspaces/ws/invite-links', '/v1/workspaces/ws/invite-links', '/v1/workspaces/ws/invite', '/v1/projects/project/members']);
  assert.deepEqual(JSON.parse(calls[2].init.body), { email: 'new@example.test', role: 'viewer' });
});

test('sharing API reports missing project accounts and permission errors without invented fallback requests', async () => {
  let calls = 0; const api = createSharingApi(async () => { calls++; return new Response('', { status: 404 }); }, 'https://example.test');
  await assert.rejects(api.invite(project, 'unknown@example.test', 'editor'), /registered account/); assert.equal(calls, 1);
  const denied = createSharingApi(async () => new Response('', { status: 403 }), 'https://example.test');
  await assert.rejects(denied.changeMember(project, 'member', null), /permission/);
});

test('sharing retains failed addresses and successful one-time invitation links across retries', async () => {
  let fail = true; const calls = [];
  const store = createSharingStore({ ...defaults, invite: async (_, email, role) => { calls.push([email, role]); if (email.startsWith('bad') && fail) throw new Error('Denied'); return { email, kind: 'pending', message: 'Created', url }; } }); const get = store.getState;
  get().present(workspace); get().edit('good@example.test, bad@example.test'); get().selectRole('viewer'); await get().invite();
  assert.equal(get().draft, 'bad@example.test'); assert.match(get().error, /failed/); assert.equal(get().results[0].url, url);
  fail = false; await get().invite(); assert.equal(get().draft, ''); assert.equal(get().results.length, 2); assert.equal(get().results[0].url, url);
  assert.deepEqual(calls, [['good@example.test', 'viewer'], ['bad@example.test', 'viewer'], ['bad@example.test', 'viewer']]);
  get().close(); assert.deepEqual(get().results, []); assert.deepEqual(get().links, []);
});

test('closing a pending invite fences the result and stops the rest of the batch; pending submission deduplicates', async () => {
  const pending = deferred(); let calls = 0;
  const store = createSharingStore({ ...defaults, invite: async () => { calls++; return pending.promise; } }); const get = store.getState;
  get().present(project); get().edit('one@example.test,two@example.test'); const old = get().invite(); await get().invite(); assert.equal(calls, 1);
  get().close(); get().present(workspace); get().edit('New draft'); pending.resolve({ kind: 'member', email: 'one@example.test', member }); await old;
  assert.equal(calls, 1); assert.equal(get().draft, 'New draft'); assert.deepEqual(get().members, []); assert.equal(get().busy, '');
});

test('link rotation needs confirmation, keeps role scope and clears secrets on disable/close', async () => {
  let allow = false, creates = 0, copies = 0;
  const store = createSharingStore({ ...defaults, load: async () => ({ members: [], links: [{ ...link, shareUrl: '' }] }), confirmReset: async role => { assert.equal(role, 'editor'); return allow; }, createLink: async (scope, role) => { creates++; assert.equal(scope.workspaceId, 'ws'); assert.equal(role, 'editor'); return link; }, copy: async value => { assert.equal(value, url); copies++; } }); const get = store.getState;
  get().present(workspace); await get().load(); await get().createLink(); assert.equal(creates, 0);
  allow = true; await get().createLink(); assert.equal(creates, 1); await get().copy('https://untrusted.test'); assert.equal(copies, 0); await get().copy(url); assert.equal(copies, 1);
  await get().disableLinks(); assert.deepEqual(get().links, []); await get().copy(url); assert.equal(copies, 1);
});

test('late loads and reset confirmations cannot mutate a new sharing session', async () => {
  const pending = deferred(); const confirm = deferred(); let creates = 0;
  const store = createSharingStore({ ...defaults, load: () => pending.promise, confirmReset: () => confirm.promise, createLink: async () => { creates++; return link; } }); const get = store.getState;
  get().present(workspace); const load = get().load(); get().close(); get().present(project); pending.resolve({ members: [], links: [link] }); await load; assert.deepEqual(get().links, []);
  get().present(workspace); await get().load(); const reset = get().createLink(); get().close(); get().present(workspace); confirm.resolve(true); await reset; assert.equal(creates, 0); assert.equal(get().busy, '');
});

test('project role mutations and deletion preserve data on failure and require an explicit remove selection', async () => {
  let fail = true, calls = 0;
  const store = createSharingStore({ ...defaults, load: async () => ({ members: [member], links: [] }), changeMember: async () => { calls++; if (fail) throw new Error('Denied'); } }); const get = store.getState;
  get().present(project); await get().load(); await get().changeMember('member', null); assert.equal(calls, 0);
  await get().changeMember('member', 'viewer'); assert.equal(get().members[0].role, 'editor'); assert.equal(get().error, 'Denied');
  fail = false; await get().changeMember('member', 'viewer'); assert.equal(get().members[0].role, 'viewer');
  get().requestRemove('member'); await get().changeMember('member', null); assert.deepEqual(get().members, []);
  get().present({ ...project, canManage: false }); await get().load(); get().edit('someone@example.test'); await get().invite(); await get().changeMember('member', 'admin'); assert.equal(calls, 3);
});
