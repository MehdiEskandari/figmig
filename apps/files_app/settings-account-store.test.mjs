import test from 'node:test';
import assert from 'node:assert/strict';
import { settingsModule } from './test-settings-module.mjs';
const deferred = () => { let resolve; const promise = new Promise(ok => { resolve = ok; }); return { promise, resolve }; };
const token = id => ({ id, name: id, token_prefix: 'prefix', created_at: '2030-01-01', expires_at: null, last_used_at: null });
function harness(request = async () => Response.json({})) {
  let identity = '1:a', deleted = 0;
  const messages = [], profiles = [], requests = [];
  const host = { identity: () => identity, request: (url, init) => { requests.push({ url, ...init }); return request(url, init); }, notify: text => messages.push(text), changed() {}, profileChanged: profile => profiles.push(profile), confirm: async () => true, prompt: async () => null, deleted: () => deleted++ };
  const owner = settingsModule.createSettingsAccountStore(host);
  owner.hydrate({ id: 'a', display_name: 'Ada', email: 'ada@example.test' });
  return { owner, host, requests, profiles, messages, identity: value => { identity = value; owner.sync(); }, get deleted() { return deleted; } };
}
test('token creation retires an older list read without losing the one-time secret', async () => {
  const gate = deferred(), h = harness(() => gate.promise);
  const pending = h.owner.load('tokens');
  h.owner.acceptForm({ kind: 'token', token: { ...token('new'), secret: 'only-once' } });
  gate.resolve(Response.json({ tokens: [token('old')] })); await pending;
  assert.deepEqual(h.owner.snapshot().security.tokens.map(t => t.id), ['new']);
  assert.equal(h.owner.snapshot().security.lastMintedSecret, 'only-once');
  h.owner.clearSecrets(); assert.equal(h.owner.snapshot().security.lastMintedSecret, '');
});
test('TOTP command supersedes stale status and closing clears setup material', async () => {
  const gate = deferred(), h = harness(() => gate.promise);
  const pending = h.owner.load('totp');
  h.owner.acceptForm({ kind: 'two-factor', action: 'disable' });
  gate.resolve(Response.json({ enabled: true, enabled_at: 'then' })); await pending;
  assert.equal(h.owner.snapshot().totp.enabled, false);
  h.owner.acceptForm({ kind: 'two-factor', action: 'enable', secret: 'secret', uri: 'uri', qr: 'qr' });
  h.owner.clearSecrets(); assert.equal(h.owner.snapshot().totp.setupSecret, '');
});
test('account switch during JSON parsing cannot publish resources or notices', async () => {
  const gate = deferred(), h = harness(async () => ({ ok: true, status: 200, json: () => gate.promise }));
  const read = h.owner.load('community'); await Promise.resolve();
  h.identity('2:b'); gate.resolve({ handle: 'ada' }); await read;
  assert.equal(h.owner.snapshot().community.profile, null); assert.deepEqual(h.messages, []);
});
test('independent revokes remove only successful ids and encode paths', async () => {
  const a = deferred(), b = deferred();
  const h = harness(async (url, init) => !init.method ? Response.json({ tokens: [token('a/a'), token('b b')] }) : url.endsWith('a%2Fa') ? a.promise : b.promise);
  await h.owner.load('tokens');
  const one = h.owner.revoke('tokens', 'a/a'), two = h.owner.revoke('tokens', 'b b');
  b.resolve(new Response(null, { status: 204 })); await two;
  a.resolve(Response.json({ message: 'Retry A' }, { status: 500 })); await one;
  assert.deepEqual(h.owner.snapshot().security.tokens.map(t => t.id), ['a/a']); assert.deepEqual(h.messages, ['Token revoked', 'Retry A']);
  assert.equal(h.requests.at(-1).url, '/v1/auth/tokens/b%20b');
});
test('sessions response resets current identity and protects the current session', async () => {
  let current = true;
  const h = harness(async () => Response.json({ sessions: [{ id: 's', is_current: current }] }));
  await h.owner.load('sessions'); await h.owner.revoke('sessions', 's'); assert.equal(h.requests.length, 1);
  current = false; await h.owner.load('sessions'); assert.equal(h.owner.snapshot().currentSessionId, null);
});
test('malformed list preserves existing resources and a retry clears the error', async () => {
  let response = { tokens: [token('saved')] }; const h = harness(async () => Response.json(response));
  await h.owner.load('tokens'); response = { tokens: [null] }; await h.owner.load('tokens');
  assert.equal(h.owner.snapshot().security.tokens[0].id, 'saved'); assert.ok(h.owner.snapshot().security.tokensError);
  response = { tokens: [] }; await h.owner.load('tokens'); assert.equal(h.owner.snapshot().security.tokensError, '');
});
test('account change and panel close fence pending generic prompts', async () => {
  for (const change of [h => h.identity('2:b'), h => h.owner.clearSecrets()]) {
    const gate = deferred(), h = harness(); h.host.prompt = () => gate.promise;
    const edit = h.owner.edit('name'); change(h); gate.resolve('New name'); await edit;
    assert.equal(h.requests.length, 0); assert.equal(h.profiles.length, 0);
  }
});
test('app revoke confirmation does not cross an actor change', async () => {
  const gate = deferred(), h = harness(async () => Response.json({ connected: [{ authorization_id: 'app', scopes: [] }] }));
  await h.owner.load('apps'); h.host.confirm = () => gate.promise;
  const revoke = h.owner.revoke('apps', 'app'); h.identity('2:b'); gate.resolve(true); await revoke;
  assert.equal(h.requests.length, 1);
});
test('successful profile patch updates only its field and fences earlier bootstrap profile', async () => {
  const h = harness(async () => Response.json({ display_name: 'Grace', avatar_url: 'stale-avatar' }));
  const ticket = h.owner.captureProfile(); h.host.prompt = async () => 'Grace';
  h.owner.acceptProfile({ avatar_url: 'new-avatar' }); await h.owner.edit('name');
  assert.equal(h.owner.snapshot().profile.avatar, 'new-avatar'); assert.equal(h.owner.snapshot().profile.name, 'Grace');
  assert.equal(h.owner.hydrate({ display_name: 'Old' }, ticket), false);
});
test('TOTP confirmation deduplicates and ignores a closed panel completion', async () => {
  const gate = deferred(), h = harness(() => gate.promise);
  h.owner.acceptForm({ kind: 'two-factor', action: 'enable', secret: 'secret', uri: 'uri', qr: 'qr' });
  const first = h.owner.confirmTotp('123456'); await h.owner.confirmTotp('123456'); assert.equal(h.requests.length, 1);
  h.owner.clearSecrets(); gate.resolve(new Response(null, { status: 204 })); await first;
  assert.equal(h.owner.snapshot().totp.enabled, false); assert.equal(h.owner.snapshot().totp.busy, false);
  assert.equal(h.owner.snapshot().totp.setupSecret, '');
});
test('deletion captures both confirmations and does not delete a replacement account', async () => {
  const gate = deferred(), h = harness(); h.host.prompt = () => gate.promise;
  const deletion = h.owner.deleteAccount(); await Promise.resolve(); h.identity('2:b'); gate.resolve('ada@example.test'); await deletion;
  assert.equal(h.requests.length, 0); assert.equal(h.deleted, 0);
});
test('dispose aborts active resource requests and ignores their eventual response', async () => {
  const gate = deferred(), h = harness(() => gate.promise); const read = h.owner.load('tokens');
  h.owner.dispose(); assert.equal(h.requests[0].signal.aborted, true);
  gate.resolve(Response.json({ tokens: [token('late')] })); await read;
  assert.equal(h.owner.snapshot().security.tokens.length, 0);
});
