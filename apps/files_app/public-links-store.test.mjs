import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/public-links/store';export * from './src/features/public-links/api';export * from './src/features/file-metadata/store';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createPublicLinksStore, createPublicLink, listPublicLinks, createFileMetadataStore } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const origin = 'http://127.0.0.1:8123', token = `fmshr_${'a'.repeat(43)}`, good = { id: 'token-1', role: 'viewer', token, share_url: `${origin}/share/#share=${token}` };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const deferred = () => { let resolve; const promise = new Promise(done => resolve = done); return { promise, resolve }; };
function harness() {
  const scope = { identity: 'account', workspaceId: 'selected', view: 'recents', enabled: true }, rows = [{ id: 'a', workspaceId: 'actual', title: 'File', role: 'editor', trashed: false, tags: [] }], calls = [], copies = [], messages = [], confirmations = [], focus = [];
  let now = Date.parse('2026-01-01'), answer = true, confirmGate = null, copyGate = null, copyFailure = false, response = () => json(good, 201);
  const request = async (url, init) => { calls.push({ url, ...init }); return response(url, init); };
  const metadata = createFileMetadataStore({ scope: () => scope, file: id => rows.find(row => row.id === id) || null, starred: () => false, request, promptTag: async () => null, confirmRemoveTag: async () => false, cancelDialog() {}, commit() {}, changed() {}, notify() {}, focus() {} });
  const store = createPublicLinksStore({ origin, scope: () => scope, file: id => rows.find(row => row.id === id) || null, request, reserve: (ids, options) => metadata.getState().reserve(ids, options),
    copy: async (url, current) => { assert.equal(current(), true); copies.push(url); if (copyGate) await copyGate.promise; if (copyFailure) throw Error('Denied'); },
    confirm: async (...args) => { confirmations.push(args); return confirmGate ? confirmGate.promise : answer; }, cancelConfirm: () => { confirmations.push('cancelled'); confirmGate?.resolve(false); },
    restoreFocus: id => focus.push(id), notify: message => messages.push(message),
  }, () => now);
  return { s: store.getState, m: metadata.getState, scope, rows, calls, copies, messages, confirmations, focus, respond(fn) { response = fn; }, setNow(value) { now = value; }, setAnswer(value) { answer = value; }, setConfirmGate(value) { confirmGate = value; }, setCopyGate(value) { copyGate = value; }, failCopy(value) { copyFailure = value; } };
}
test('viewer-only creation validates canonical ID, origin, fragment bearer and expiry before copy', async () => {
  const signal = new AbortController().signal;
  assert.deepEqual(await createPublicLink(async () => json(good), 'a', origin, signal, () => 0), { id: good.id, url: good.share_url, expiresAt: null });
  for (const patch of [{ id: '../bad' }, { role: 'editor' }, { token: 'short' }, { share_url: `https://other.test/share/#share=${token}` }, { share_url: `${origin}/share/?share=${token}` }, { share_url: `${origin}/share/#share=${token}&extra=1` }, { share_url: `${origin}/design/#share=${token}` }, { share_url: `http://user@127.0.0.1:8123/share/#share=${token}` }, { share_url: 'javascript:alert(1)' }, { expires_at: 'bad' }, { expires_at: '2025-01-01' }]) {
    await assert.rejects(createPublicLink(async () => json({ ...good, ...patch }), 'a', origin, signal, () => Date.parse('2026-01-01')), /could not be verified/);
  }
});
test('malformed token lists cannot be interpreted as zero active links or unsafe delete paths', async () => {
  for (const value of [{}, { tokens: null }, { tokens: [{ id: 'one' }] }, { tokens: [{ id: '../bad', revoked: false }] }, { tokens: [{ id: 'same', revoked: false }, { id: 'same', revoked: false }] }]) await assert.rejects(listPublicLinks(async () => json(value), 'a', new AbortController().signal));
  assert.deepEqual(await listPublicLinks(async () => json({ tokens: [{ id: 'one', revoked: false }, { id: 'old', revoked: true }] }), 'a', new AbortController().signal), ['one']);
});
test('mint serializes with metadata and repeated submissions, then copies from page memory without reminting', async () => {
  const h = harness(), gate = deferred(); h.respond(() => gate.promise);
  const first = h.s().execute('copy', 'a'); assert.equal(h.s().statuses.a.busy, true);
  assert.equal(await h.s().execute('copy', 'a'), false); assert.equal(await h.m().execute('star', 'a'), false); assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].url, '/v1/documents/a/share-tokens'); assert.deepEqual(JSON.parse(h.calls[0].body), { role: 'viewer' });
  gate.resolve(json(good)); assert.equal(await first, true); assert.equal(h.s().hasFresh('a'), true);
  assert.equal(await h.s().execute('copy', 'a'), true); assert.equal(h.calls.length, 1); assert.equal(h.copies.length, 2); assert.equal(JSON.stringify(h.s()).includes(token), false); assert.equal(h.m().statuses.a.busy, false);
});
test('failed clipboard retains its verified link and retries copying without minting another bearer', async () => {
  const h = harness(); h.failCopy(true); assert.equal(await h.s().execute('copy', 'a'), false); assert.equal(h.s().hasFresh('a'), true); assert.match(h.messages.at(-1), /Choose Copy public link/);
  h.failCopy(false); assert.equal(await h.s().execute('copy', 'a'), true); assert.equal(h.calls.length, 1);
});
test('flag, identity, missing file, Trash and viewer ACL gates cannot issue a public-link request', async () => {
  for (const change of [h => h.scope.enabled = false, h => h.scope.identity = '', h => h.rows.length = 0, h => h.rows[0].trashed = true, h => h.rows[0].role = 'viewer']) { const h = harness(); change(h); assert.equal(await h.s().execute('copy', 'a'), false); assert.equal(await h.s().execute('revoke', 'a'), false); assert.equal(h.calls.length, 0); }
});
test('account, workspace, view, feature and permission changes fence late mint, abort and clear cached bearers', async () => {
  for (const change of [h => h.scope.identity = 'other', h => h.scope.workspaceId = 'other', h => h.scope.view = 'drafts', h => h.scope.enabled = false, h => h.rows[0].role = 'viewer', h => h.rows[0].workspaceId = 'other', h => h.rows[0].trashed = true]) {
    const h = harness(), gate = deferred(); h.respond(() => gate.promise); const run = h.s().execute('copy', 'a'); change(h); h.s().sync(); gate.resolve(json(good)); await run;
    assert.equal(h.calls[0].signal.aborted, true); assert.equal(h.copies.length, 0); assert.equal(h.s().hasFresh('a'), false); assert.equal(h.messages.length, 0);
  }
  const h = harness(); await h.s().execute('copy', 'a'); h.scope.identity = 'another'; h.s().sync(); assert.equal(h.s().hasFresh('a'), false); h.scope.identity = 'account'; assert.equal(h.s().hasFresh('a'), false);
});
test('bearer expiry is checked after response decode and before cached reuse', async () => {
  const h = harness(); h.respond(() => json({ ...good, expires_at: '2026-01-02' })); await h.s().execute('copy', 'a'); h.setNow(Date.parse('2026-01-03')); assert.equal(h.s().hasFresh('a'), false);
  assert.equal(await h.s().execute('copy', 'a'), false); assert.equal(h.copies.length, 1);
});
test('revocation Cancel restores focus after releasing the shared write lease and does not list', async () => {
  const h = harness(); h.setAnswer(false); assert.equal(await h.s().execute('revoke', 'a'), false); assert.equal(h.calls.length, 0); assert.deepEqual(h.focus, ['a']); assert.equal(h.m().statuses.a.busy, false);
});
test('revocation lists current rows, deletes each active token, accepts already-revoked 404 and discards cache', async () => {
  const h = harness(); await h.s().execute('copy', 'a'); h.respond((url, init) => init.method === 'GET' ? json({ tokens: [{ id: 'one', revoked: false }, { id: 'old', revoked: true }, { id: 'two', revoked: false }] }) : new Response(null, { status: url.endsWith('two') ? 404 : 204 }));
  assert.equal(await h.s().execute('revoke', 'a'), true); assert.deepEqual(h.calls.slice(1).map(row => [row.method, row.url]), [['GET', '/v1/documents/a/share-tokens'], ['DELETE', '/v1/documents/a/share-tokens/one'], ['DELETE', '/v1/documents/a/share-tokens/two']]); assert.equal(h.s().hasFresh('a'), false); assert.equal(h.messages.at(-1), 'Public links revoked');
});
test('partial revocation retains accurate progress, invalidates cached copies and re-lists on retry', async () => {
  const h = harness(); await h.s().execute('copy', 'a'); let remaining = ['one', 'two'], fail = true;
  h.respond((url, init) => { if (init.method === 'GET') return json({ tokens: remaining.map(id => ({ id, revoked: false })) }); if (url.endsWith('two') && fail) return new Response(null, { status: 503 }); remaining = remaining.filter(id => !url.endsWith(id)); return new Response(null, { status: 204 }); });
  assert.equal(await h.s().execute('revoke', 'a'), false); assert.match(h.messages.at(-1), /^1 link revoked\./); assert.equal(h.s().hasFresh('a'), false); fail = false; assert.equal(await h.s().execute('revoke', 'a'), true); assert.deepEqual(remaining, []); assert.equal(h.calls.filter(row => row.method === 'GET').length, 2);
});
test('replacement during confirmation/list/delete prevents every subsequent transport and notification', async () => {
  for (const stage of ['confirm', 'list', 'delete']) {
    const h = harness(), gate = deferred(); if (stage === 'confirm') h.setConfirmGate(gate);
    h.respond((url, init) => stage === 'list' || init.method === 'DELETE' ? gate.promise : json({ tokens: [{ id: 'one', revoked: false }, { id: 'two', revoked: false }] }));
    const run = h.s().execute('revoke', 'a'); for (let i = 0; i < 15; i++) await Promise.resolve(); h.scope.identity = 'other'; h.s().sync(); const count = h.calls.length;
    gate.resolve(stage === 'confirm' ? true : stage === 'list' ? json({ tokens: [{ id: 'one', revoked: false }] }) : new Response(null, { status: 204 })); await run;
    assert.equal(h.calls.length, count); assert.equal(h.messages.length, 0); assert.equal(h.s().statuses.a?.busy, false);
  }
});
test('late clipboard completion and retired finally cannot publish over a replacement task', async () => {
  const h = harness(), gate = deferred(); h.setCopyGate(gate); const old = h.s().execute('copy', 'a'); for (let i = 0; i < 15; i++) await Promise.resolve(); h.scope.identity = 'other'; h.s().sync();
  const confirmGate = deferred(); h.setConfirmGate(confirmGate); const current = h.s().execute('revoke', 'a'); gate.resolve(); await old; assert.equal(h.s().statuses.a.busy, true);
  h.scope.view = 'drafts'; h.s().sync(); await current; assert.ok(h.confirmations.includes('cancelled')); assert.equal(h.messages.length, 0);
});

test('response decoding rechecks the operation identity before caching or copying', async () => {
  const h = harness(), gate = deferred(); h.respond(() => ({ ok: true, status: 201, json: () => gate.promise }));
  const run = h.s().execute('copy', 'a'); await Promise.resolve(); await Promise.resolve(); h.scope.identity = 'new-account'; gate.resolve(good); await run;
  assert.equal(h.copies.length, 0); assert.equal(h.s().hasFresh('a'), false); assert.equal(h.calls[0].signal.aborted, true);
});
test('permission denial invalidates a previously fresh token and malformed lists never announce success', async () => {
  const h = harness(); await h.s().execute('copy', 'a'); h.respond(() => new Response(null, { status: 403 }));
  assert.equal(await h.s().execute('revoke', 'a'), false); assert.equal(h.s().hasFresh('a'), false); assert.match(h.messages.at(-1), /permission/);
  h.respond(() => json({})); assert.equal(await h.s().execute('revoke', 'a'), false); assert.match(h.messages.at(-1), /could not be verified/); assert.equal(h.calls.filter(row => row.method === 'DELETE').length, 0);
});
