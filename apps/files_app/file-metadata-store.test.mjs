import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/file-metadata/store';export * from './src/features/file-metadata/api';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createFileMetadataStore, writeFileMetadata, validateFileTag } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const file = id => ({ id, workspaceId: 'actual/file-workspace', title: 'Original', role: 'owner', tags: ['design'] });
function harness(respond) {
  const scope = { identity: 'account', workspaceId: 'selected-workspace', view: 'recents' }, files = new Map([['file/a', file('file/a')], ['file/b', file('file/b')]]), stars = new Set(), calls = [], commits = [], messages = [], focused = [];
  let prompt = async () => 'new-tag', confirm = async () => true, cancelled = 0;
  const store = createFileMetadataStore({ scope: () => ({ ...scope }), file: id => files.get(id) || null, starred: id => stars.has(id),
    request: async (url, init) => { calls.push({ url, ...init }); return respond ? respond(url, init) : init.method === 'PATCH' ? Response.json({ id: decodeURIComponent(url.split('/')[3]), workspace_id: 'actual/file-workspace', name: JSON.parse(init.body).name, tags: [] }) : new Response(null, { status: 204 }); },
    promptTag: value => prompt(value), confirmRemoveTag: (value, tag) => confirm(value, tag), cancelDialog: () => cancelled++,
    commit: (target, change) => { commits.push({ target, change }); const row = files.get(target.id); if (change.title) row.title = change.title; if (change.addTag) row.tags.push(change.addTag); if (change.removeTag) row.tags = row.tags.filter(tag => tag !== change.removeTag); if (change.starred === true) stars.add(target.id); if (change.starred === false) stars.delete(target.id); },
    changed() {}, notify: message => messages.push(message), focus: id => focused.push(id),
  });
  return { s: store.getState, scope, files, stars, calls, commits, messages, focused, cancelled: () => cancelled, prompt: fn => { prompt = fn; }, confirm: fn => { confirm = fn; } };
}
test('metadata transport encodes IDs/tags, trims names and uses the actual file workspace while publishing only the authoritative name', async () => {
  const calls = [], target = file('file/a'), signal = new AbortController().signal;
  const change = await writeFileMetadata(async (url, init) => { calls.push({ url, ...init }); return Response.json({ id: target.id, workspace_id: target.workspaceId, name: 'Canonical', tags: [] }); }, 'rename', target, '  Typed  ', signal);
  assert.deepEqual(change, { title: 'Canonical' }); assert.deepEqual(JSON.parse(calls[0].body), { name: 'Typed' }); assert.equal(calls[0].url, '/v1/documents/file%2Fa'); assert.equal(calls[0].signal, signal);
  for (const [action, value] of [['star', true], ['star', false], ['tag-add', ' new_tag '], ['tag-remove', 'new_tag']]) await writeFileMetadata(async (url, init) => { calls.push({ url, ...init }); return new Response(null, { status: 204 }); }, action, target, value, signal);
  assert.deepEqual(calls.slice(1).map(row => [row.method, row.url]), [['POST', '/v1/documents/file%2Fa/star'], ['DELETE', '/v1/documents/file%2Fa/star'], ['POST', '/v1/documents/file%2Fa/tags'], ['DELETE', '/v1/documents/file%2Fa/tags/new_tag']]);
});
test('rename response identity/workspace/name and tag syntax fail closed before local publication', async () => {
  for (const change of [{ id: 'another' }, { workspace_id: 'selected-workspace' }, { name: '' }]) await assert.rejects(writeFileMetadata(async () => Response.json({ id: 'file/a', workspace_id: 'actual/file-workspace', name: 'Name', ...change }), 'rename', file('file/a'), 'Name', new AbortController().signal));
  for (const tag of ['', 'A', 'a b', 'a/'.repeat(20), 'é']) assert.throws(() => validateFileTag(tag));
  assert.equal(validateFileTag(' design_system-1 '), 'design_system-1');
});
test('rename validates, preserves a failed draft, serializes Enter and publishes canonical name without losing tags', async () => {
  let fail = true; const gate = deferred(), h = harness(() => fail ? Response.json({ message: 'Try again' }, { status: 503 }) : gate.promise);
  h.s().beginRename('file/a'); h.s().editRename(' '); await h.s().submitRename(); assert.equal(h.calls.length, 0); assert.match(h.s().rename.error, /empty/);
  h.s().editRename('  Typed  '); await h.s().submitRename(); assert.equal(h.s().rename.draft, '  Typed  '); assert.equal(h.files.get('file/a').title, 'Original'); assert.match(h.s().rename.error, /Try again/);
  fail = false; const pending = h.s().submitRename(); await h.s().submitRename(); h.s().editRename('Blocked'); assert.equal(h.calls.length, 2); assert.equal(h.s().rename.draft, '  Typed  ');
  gate.resolve(Response.json({ id: 'file/a', workspace_id: 'actual/file-workspace', name: 'Canonical', tags: [] })); await pending;
  assert.equal(h.s().rename.id, ''); assert.equal(h.files.get('file/a').title, 'Canonical'); assert.deepEqual(h.files.get('file/a').tags, ['design']); assert.equal(h.focused.at(-1), 'file/a');
});
test('failed metadata writes preserve unrelated changes and confirmed star state', async () => {
  const gate = deferred(), h = harness(() => gate.promise), pending = h.s().execute('star', 'file/a');
  h.files.get('file/b').title = 'Concurrent'; h.files.get('file/a').tags.push('external'); assert.equal(h.stars.size, 0);
  gate.resolve(Response.json({}, { status: 503 })); await pending;
  assert.equal(h.files.get('file/b').title, 'Concurrent'); assert.deepEqual(h.files.get('file/a').tags, ['design', 'external']); assert.equal(h.commits.length, 0);
});
test('overlapping metadata actions serialize per file while independent files can proceed', async () => {
  const gate = deferred(), h = harness(url => url.includes('file%2Fa') ? gate.promise : new Response(null, { status: 204 }));
  const pending = h.s().execute('star', 'file/a'); assert.equal(await h.s().execute('tag-add', 'file/a', 'busy'), false);
  assert.equal(await h.s().execute('tag-add', 'file/b', 'parallel'), true); assert.equal(h.calls.length, 2);
  gate.resolve(new Response(null, { status: 204 })); await pending; assert.equal(h.stars.has('file/a'), true); assert.deepEqual(h.files.get('file/b').tags, ['design', 'parallel']);
});
test('tag prompts/cancellation, duplicate tags and invalid input do not send a mutation', async () => {
  const h = harness(); h.prompt(async () => null); await h.s().execute('tag-add', 'file/a'); h.confirm(async () => false); await h.s().execute('tag-remove', 'file/a', 'design');
  await h.s().execute('tag-add', 'file/a', 'design'); await h.s().execute('tag-add', 'file/a', 'Invalid!'); assert.equal(h.calls.length, 0);
  h.confirm(async () => true); await h.s().execute('tag-remove', 'file/a', 'design'); assert.deepEqual(h.files.get('file/a').tags, []);
});
test('file-level roles allow viewer stars but gate rename and tags independently of the selected workspace', async () => {
  const h = harness(); h.files.get('file/a').role = 'viewer'; h.s().beginRename('file/a'); assert.equal(h.s().rename.id, '');
  assert.equal(await h.s().execute('tag-add', 'file/a', 'forbidden'), false); assert.equal(await h.s().execute('rename', 'file/a', 'forbidden'), false);
  assert.equal(await h.s().execute('star', 'file/a'), true); assert.equal(h.calls.length, 1);
});
test('account/workspace/view changes during decode cancel rename and never publish stale metadata', async () => {
  for (const field of ['identity', 'workspaceId', 'view']) {
    const gate = deferred(), h = harness(() => ({ ok: true, json: () => gate.promise })); h.s().beginRename('file/a'); h.s().editRename('Pending'); const pending = h.s().submitRename();
    await new Promise(setImmediate); h.scope[field] = 'different'; h.s().sync(); gate.resolve({ id: 'file/a', workspace_id: 'actual/file-workspace', name: 'Late' }); await pending;
    assert.equal(h.s().rename.id, ''); assert.equal(h.calls[0].signal.aborted, true); assert.equal(h.commits.length, 0); assert.equal(h.messages.length, 0);
  }
});
test('role revocation aborts pending metadata and retains a read-only rename draft', async () => {
  const gate = deferred(), h = harness(() => gate.promise); h.s().beginRename('file/a'); h.s().editRename('Draft'); const pending = h.s().submitRename();
  h.files.get('file/a').role = 'viewer'; h.s().sync(); assert.equal(h.calls[0].signal.aborted, true); assert.equal(h.s().rename.denied, true); h.s().editRename('Lost');
  gate.resolve(Response.json({ id: 'file/a', workspace_id: 'actual/file-workspace', name: 'Late' })); await pending;
  assert.equal(h.commits.length, 0); assert.equal(h.s().rename.draft, 'Draft'); assert.equal(h.s().rename.busy, false);
  h.files.get('file/a').role = 'editor'; h.s().sync(); assert.equal(h.s().rename.denied, false);
});
test('cancelling a pending rename and starting another fences the old response and keeps the new draft', async () => {
  const gate = deferred(), h = harness(() => gate.promise); h.s().beginRename('file/a'); h.s().editRename('Old'); const pending = h.s().submitRename();
  h.s().cancelRename(); h.s().beginRename('file/b'); h.s().editRename('New draft'); gate.resolve(Response.json({ id: 'file/a', workspace_id: 'actual/file-workspace', name: 'Late' })); await pending;
  assert.equal(h.s().rename.id, 'file/b'); assert.equal(h.s().rename.draft, 'New draft'); assert.equal(h.s().rename.busy, false); assert.equal(h.commits.length, 0);
});
test('scope change dismisses an owned tag confirmation and a late approval cannot mutate', async () => {
  const gate = deferred(), h = harness(); h.confirm(() => gate.promise); const pending = h.s().execute('tag-remove', 'file/a', 'design');
  h.scope.identity = 'different'; h.s().sync(); gate.resolve(true); await pending; assert.equal(h.cancelled(), 1); assert.equal(h.calls.length, 0);
});
test('read tickets fence old sequences and revisions and refresh only the invalidated current scope', async () => {
  const h = harness(), old = h.s().captureRead(), latest = h.s().captureRead(); assert.equal(h.s().acceptsRead(old), false);
  await h.s().execute('rename', 'file/a', 'Confirmed'); assert.equal(h.s().acceptsRead(latest), false); assert.equal(h.s().shouldRefreshRead(latest), true); assert.equal(h.s().shouldRefreshRead(old), false);
  const fresh = h.s().captureRead(); assert.equal(h.s().acceptsRead(fresh), true); h.scope.identity = 'replacement'; assert.equal(h.s().shouldRefreshRead(fresh), false); assert.equal(h.s().acceptsRead(fresh), false);
});
