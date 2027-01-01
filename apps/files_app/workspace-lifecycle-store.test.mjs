import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/workspace-lifecycle/store';export * from './src/features/workspace-lifecycle/api';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createWorkspaceLifecycleStore, createWorkspace, leaveWorkspace } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const tick = () => new Promise(setImmediate);
const workspace = { id: 'new-workspace', name: 'Canonical team', plan: 'free', your_role: 'owner', logo_url: null };
function harness(respond) {
  const scope = { workspaceId: 'old/a', identity: 'account', route: 'recents', name: 'Original team', role: 'editor' };
  const calls = [], created = [], left = [], closed = [], messages = [];
  const store = createWorkspaceLifecycleStore({ scope: () => ({ ...scope }),
    request: async (url, init) => { calls.push({ url, ...init }); return respond ? respond(url, init) : init.method === 'POST' ? Response.json(workspace) : new Response(null, { status: 204 }); },
    created: row => { created.push(row); scope.workspaceId = row.id; store.getState().sync(); }, left: id => { left.push(id); scope.workspaceId = 'next'; store.getState().sync(); },
    closed: reason => closed.push(reason), notify: message => messages.push(message),
  });
  return { store, s: store.getState, scope, calls, created, left, closed, messages };
}
test('workspace creation trims the name, confirms owner/profile and rejects malformed or unsafe responses', async () => {
  const calls = [], signal = new AbortController().signal;
  const result = await createWorkspace(async (url, init) => { calls.push({ url, ...init }); return Response.json(workspace); }, '  Team  ', signal);
  assert.deepEqual(result, workspace); assert.deepEqual(JSON.parse(calls[0].body), { name: 'Team' }); assert.equal(calls[0].signal, signal);
  await assert.rejects(createWorkspace(async () => { throw Error('must not send'); }, ' ', signal), /required/);
  for (const change of [{ id: '' }, { name: '' }, { plan: '' }, { your_role: 'editor' }, { logo_url: 'javascript:alert(1)' }]) {
    await assert.rejects(createWorkspace(async () => Response.json({ ...workspace, ...change }), 'Team', signal));
  }
});
test('leaving encodes the membership endpoint, treats 404 as settled and preserves backend owner errors', async () => {
  const calls = [], signal = new AbortController().signal;
  await leaveWorkspace(async (url, init) => { calls.push({ url, ...init }); return new Response(null, { status: 404 }); }, 'team/a', signal);
  assert.equal(calls[0].url, '/v1/workspaces/team%2Fa/membership'); assert.equal(calls[0].method, 'DELETE'); assert.equal(calls[0].signal, signal);
  await assert.rejects(leaveWorkspace(async () => Response.json({ message: 'Transfer ownership first' }, { status: 400 }), 'team', signal), /Transfer ownership/);
});
test('create validates, keeps a failed draft, serializes and resolves only after canonical workspace publication', async () => {
  let fail = true; const gate = deferred(), h = harness(() => fail ? Response.json({ message: 'Retry creation' }, { status: 503 }) : gate.promise);
  const result = h.s().present('create'); h.s().edit(' '); await h.s().submit(); assert.equal(h.calls.length, 0); assert.match(h.s().error, /required/);
  h.s().edit(' Typed team '); await h.s().submit(); assert.equal(h.s().draft, ' Typed team '); assert.equal(h.s().error, 'Retry creation'); assert.equal(h.created.length, 0);
  fail = false; const submitting = h.s().submit(); h.s().edit('Blocked draft'); await h.s().submit(); assert.equal(h.calls.length, 2); assert.equal(h.s().draft, ' Typed team ');
  gate.resolve(Response.json(workspace)); await submitting; assert.deepEqual(await result, workspace); assert.equal(h.scope.workspaceId, workspace.id); assert.equal(h.s().kind, null); assert.deepEqual(h.closed, ['complete']);
});
test('owner leave and missing membership are blocked before transport, but a viewer can leave', async () => {
  for (const role of ['owner', '', 'viewer']) {
    const h = harness(); h.scope.role = role; const result = h.s().present('leave'); await h.s().submit();
    assert.equal(h.calls.length, role === 'viewer' ? 1 : 0);
    if (role === 'viewer') { await result; assert.deepEqual(h.left, ['old/a']); }
    else { assert.match(h.s().error, role === 'owner' ? /ownership/ : /member/); h.s().close(); await result; }
  }
});
test('leaving preserves current membership on failure and only retires it after confirmed success', async () => {
  let fail = true; const h = harness(() => fail ? Response.json({ message: 'Leave denied' }, { status: 403 }) : new Response(null, { status: 204 }));
  const result = h.s().present('leave'); await h.s().submit(); assert.equal(h.scope.workspaceId, 'old/a'); assert.equal(h.s().error, 'Leave denied'); assert.equal(h.left.length, 0);
  fail = false; await h.s().submit(); await result; assert.deepEqual(h.left, ['old/a']); assert.equal(h.s().kind, null);
});
test('dismissal aborts pending creation, resolves its caller and cannot erase a replacement form', async () => {
  const gate = deferred(), h = harness(() => gate.promise), first = h.s().present('create'); h.s().edit('Old'); const pending = h.s().submit();
  h.s().close(); assert.equal(await first, null); assert.equal(h.calls[0].signal.aborted, true);
  const next = h.s().present('create'); h.s().edit('New draft'); gate.resolve(Response.json(workspace)); await pending;
  assert.equal(h.created.length, 0); assert.equal(h.s().draft, 'New draft'); assert.equal(h.s().busy, false); assert.equal(h.s().error, '');
  h.s().close(); await next;
});
test('workspace/account/route changes during response decoding fence creation and membership publication', async () => {
  for (const field of ['workspaceId', 'identity', 'route']) {
    const body = deferred(), h = harness(() => ({ ok: true, json: () => body.promise })), result = h.s().present('create'); h.s().edit('Pending'); const pending = h.s().submit();
    await tick(); h.scope[field] = 'replacement'; h.s().sync(); assert.equal(await result, null); assert.equal(h.calls[0].signal.aborted, true);
    body.resolve(workspace); await pending; assert.equal(h.created.length, 0); assert.equal(h.messages.length, 0); assert.equal(h.s().kind, null);
  }
  const gate = deferred(), h = harness(() => gate.promise), result = h.s().present('leave'), pending = h.s().submit();
  h.scope.identity = 'another account'; h.s().sync(); await result; gate.resolve(new Response(null, { status: 204 })); await pending; assert.equal(h.left.length, 0);
});
test('live leave-role changes cancel pending work and ordinary refreshes preserve the keyed name draft', async () => {
  const gate = deferred(), h = harness(() => gate.promise), result = h.s().present('leave'), pending = h.s().submit();
  h.scope.role = 'owner'; h.s().sync(); assert.equal(await result, null); assert.equal(h.calls[0].signal.aborted, true); gate.resolve(new Response(null, { status: 204 })); await pending; assert.equal(h.left.length, 0);
  const create = h.s().present('create'); h.s().edit('Keep this'); h.scope.name = 'Fresh name'; h.s().sync(); assert.equal(h.s().draft, 'Keep this'); assert.equal(h.s().scope.name, 'Fresh name'); h.s().close(); await create;
});
test('creation can bootstrap an account with no workspace and replacing a dialog settles the old caller', async () => {
  const h = harness(); h.scope.workspaceId = ''; const first = h.s().present('create'); h.s().edit('Discarded');
  const second = h.s().present('create'); assert.equal(await first, null); assert.equal(h.s().draft, ''); h.s().edit('First team'); await h.s().submit(); assert.deepEqual(await second, workspace);
  h.scope.identity = ''; assert.equal(await h.s().present('create'), null); assert.equal(h.s().kind, null);
});
