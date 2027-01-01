import assert from 'node:assert/strict';
import test from 'node:test';
import { entry, memoryStorage, deferred } from '../login_app/test-entry-module.mjs';
const token = `fmve_${'A'.repeat(43)}`;
const invite = `fmwi_${'B'.repeat(43)}`;
function fixture(location = {}, now = Date.now()) {
  const storage = memoryStorage(), persistent = memoryStorage();
  const handoffs = entry.createEntryHandoffs(storage, persistent, () => now);
  const paths = [];
  const capture = () => handoffs.capture({ pathname: '/invite/', search: '', hash: '', ...location }, path => paths.push(path));
  return { storage, persistent, handoffs, paths, capture };
}
test('verification fragment is synchronously stripped into short-lived session storage', () => {
  const f = fixture({ hash: `#verify-email=${token}` });
  assert.equal(f.capture(), 'captured-verification'); assert.deepEqual(f.paths, ['/invite/']);
  assert.equal(f.persistent.values.size, 0); assert.equal(f.handoffs.readVerification().token, token);
});
test('verification handoff expires and is never recovered from persistent storage', () => {
  const f = fixture({}, 1000); f.persistent.setItem(entry.PENDING_EMAIL_VERIFICATION_SESSION_KEY, token);
  assert.equal(f.handoffs.saveVerification(token, 1000), true); assert.equal(f.persistent.values.size, 0);
  assert.equal(f.handoffs.readVerification(1000 + entry.HANDOFF_TTL_MS), null); assert.equal(f.storage.values.size, 0);
});
test('query, legacy hash, duplicate, mixed and legacy path credentials fail closed', () => {
  for (const location of [{ search: `?verify-email=${token}` }, { search: `?token=${invite}` }, { hash: `#${token}` }, { pathname: `/invite/${invite}` }, { hash: `#verify-email=${token}&verify-email=${token}` }, { hash: `#verify-email=${token}&invite=${invite}` }]) {
    const f = fixture(location); assert.equal(f.capture(), 'rejected'); assert.equal(f.handoffs.readVerification(), null); assert.equal(f.handoffs.readInvite(), null); assert.doesNotMatch(f.paths[0], /fmve_|fmwi_|verify-email/);
  }
});
test('unstrippable fragments and invalid handoff timestamps never reach a request', () => {
  const f = fixture(); assert.equal(f.handoffs.capture({ pathname: '/invite/', search: '', hash: `#invite=${invite}` }, () => { throw new Error('history denied'); }), 'rejected');
  for (const record of [ { token, created_at: Date.now() + 120000, expires_at: Date.now() + 130000 }, { token, created_at: 0, expires_at: Infinity }, { token, created_at: Date.now(), expires_at: Date.now() + 700000 } ]) {
    f.storage.setItem(entry.PENDING_EMAIL_VERIFICATION_SESSION_KEY, JSON.stringify(record)); assert.equal(f.handoffs.readVerification(), null);
  }
});
function withStore(f, overrides = {}) {
  const calls = [], navigation = [];
  const store = entry.createEntryStore({ handoffs: f.handoffs, capture: f.capture, identity: () => 'account', inspect: async () => Response.json({ workspace_name: 'Fixture', role: 'viewer' }), request: async (path, init) => { calls.push({ path, init }); return Response.json({}); }, navigateFiles: id => navigation.push(['files', id]), navigateLogin: options => navigation.push(['login', options]), now: Date.now, schedule: () => () => {}, ...overrides });
  return { store, get: store.getState, calls, navigation };
}
test('bootstrap strips the fragment before every auth check and uses a constant login handoff', async () => {
  const f = fixture({ hash: `#verify-email=${token}` }); let checked = false;
  const s = withStore(f, { identity: () => { assert.equal(f.paths[0], '/invite/'); checked = true; return null; } }); await s.get().start();
  assert.equal(checked, true); assert.deepEqual(s.navigation, [['login', undefined]]); assert.equal(s.calls.length, 0); assert.equal(f.handoffs.readVerification().token, token);
});
test('confirmation sends the token only in JSON and consumes after success', async () => {
  const f = fixture({ hash: `#verify-email=${token}` }); const pending = deferred();
  const s = withStore(f, { request: async (path, init) => { s.calls.push({ path, init }); return pending.promise; } });
  const request = s.get().start(); assert.equal(f.handoffs.readVerification().token, token); assert.equal(s.calls[0].path, '/v1/auth/email-verification/confirm'); assert.deepEqual(JSON.parse(s.calls[0].init.body), { token });
  pending.resolve(Response.json({})); await request; assert.equal(f.handoffs.readVerification(), null); assert.equal(s.get().phase, 'success');
});
test('invite denial preserves the original expiring handoff and exposes verification resend', async () => {
  const f = fixture({ hash: `#invite=${invite}` }); const s = withStore(f, { request: async (path, init) => { s.calls.push({ path, init }); return Response.json({}, { status: path.endsWith('/accept') ? 403 : 200 }); } });
  await s.get().start(); assert.equal(f.handoffs.readInvite(), null); await s.get().accept(); assert.equal(s.get().phase, 'verification-pending'); assert.equal(f.handoffs.readInvite().token, invite);
  await s.get().resend(); assert.equal(s.calls[1].path, '/v1/auth/email-verification/request'); assert.equal(s.get().message.kind, 'info');
});
