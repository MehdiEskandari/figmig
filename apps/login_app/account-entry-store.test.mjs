import assert from 'node:assert/strict';
import test from 'node:test';
import { entry, memoryStorage, deferred } from './test-entry-module.mjs';
const invite = `fmwi_${'A'.repeat(43)}`, otherInvite = `fmwi_${'C'.repeat(43)}`, verification = `fmve_${'B'.repeat(43)}`;
const preview = { workspace_name: 'Fixture', workspace_id: 'ws', role: 'editor' };
function fixture(overrides = {}) {
  let now = 1000, identity = 'account-a'; const timers = new Set(), calls = [], navigation = [];
  const storage = memoryStorage(), persistent = memoryStorage(); const handoffs = entry.createEntryHandoffs(storage, persistent, () => now);
  const deps = { handoffs, capture: () => 'none', identity: () => identity, inspect: async (token, signal) => { calls.push({ path: 'inspect', token, signal }); return Response.json(preview); }, request: async (path, init) => { calls.push({ path, init }); return Response.json({}); }, navigateFiles: id => navigation.push(['files', id]), navigateLogin: options => navigation.push(['login', options]), now: () => now, schedule: (callback, delay) => { const item = { callback, at: now + delay }; timers.add(item); return () => timers.delete(item); }, ...overrides };
  const store = entry.createEntryStore(deps);
  return { store, get: store.getState, handoffs, calls, navigation, storage, timers, selectAccount: value => { identity = value; }, advance(ms) { now += ms; for (const timer of [...timers]) if (timer.at <= now && timers.delete(timer)) timer.callback(); } };
}
test('preview retries the same in-memory token without extending its original expiry', async () => {
  let count = 0; const f = fixture({ inspect: async token => { assert.equal(token, invite); count++; return Response.json(count === 1 ? {} : preview, { status: count === 1 ? 503 : 200 }); } });
  f.handoffs.saveInvite(invite); await f.get().start(); assert.equal(f.get().phase, 'preview-error'); assert.equal(f.handoffs.readInvite(), null);
  f.advance(599000); await f.get().retry(); assert.equal(f.get().phase, 'invite'); assert.equal(count, 2); f.advance(1000); assert.equal(f.get().phase, 'unavailable'); await f.get().accept(); assert.equal(f.calls.length, 0);
});
test('accept retries after a transient error, deduplicates while busy and clears the capability on success', async () => {
  const pending = deferred(); let count = 0; const f = fixture({ request: async () => { count++; return count === 1 ? pending.promise : Response.json({}); } });
  f.handoffs.saveInvite(invite); await f.get().start(); const request = f.get().accept(); await f.get().accept(); assert.equal(count, 1);
  pending.resolve(Response.json({ message: 'Try again' }, { status: 503 })); await request; assert.equal(f.get().phase, 'invite'); assert.equal(f.get().message.kind, 'error');
  await f.get().accept(); assert.equal(count, 2); assert.equal(f.get().phase, 'success'); assert.equal(f.handoffs.readInvite(), null); f.advance(400); assert.deepEqual(f.navigation, [['files', undefined]]);
});
test('denial preserves only the remaining lifetime and supports an explicit different-account login', async () => {
  const f = fixture({ request: async () => Response.json({}, { status: 403 }) }); f.handoffs.saveInvite(invite); await f.get().start(); f.advance(590000); await f.get().accept();
  const record = f.handoffs.readInvite(); assert.equal(record.expires_at, 601000); assert.equal(f.get().phase, 'verification-pending');
  f.get().switchAccount(); assert.deepEqual(f.navigation, [['login', { otherAccount: true }]]); assert.equal(f.handoffs.readInvite().token, invite);
  f.advance(10000); assert.equal(f.handoffs.readInvite(), null);
});
test('verification retry keeps a handoff only until its deadline, and rejected credentials become a resend view', async () => {
  let status = 503; const f = fixture({ request: async () => Response.json({}, { status }) }); f.handoffs.saveVerification(verification); await f.get().start();
  assert.equal(f.get().phase, 'verification-retry'); assert.equal(f.handoffs.readVerification().token, verification); status = 403; await f.get().retry();
  assert.equal(f.get().phase, 'verification-pending'); assert.equal(f.handoffs.readVerification(), null);
  const expired = fixture({ request: async () => Response.json({}, { status: 503 }) }); expired.handoffs.saveVerification(verification); await expired.get().start(); expired.advance(600000); await expired.get().retry(); assert.equal(expired.get().phase, 'verification-pending'); assert.equal(expired.handoffs.readVerification(), null);
});
test('successful verification clears notice and resumes an invitation without putting either token in a URL', async () => {
  const f = fixture(); f.handoffs.saveInvite(invite); f.handoffs.saveVerification(verification); f.storage.setItem(entry.EMAIL_VERIFICATION_NOTICE_SESSION_KEY, JSON.stringify({ created_at: 1000, expires_at: 86401000 }));
  await f.get().start(); assert.equal(f.get().phase, 'success'); assert.equal(f.handoffs.readVerification(), null); assert.equal(f.handoffs.readNotice(), null);
  f.advance(400); await new Promise(resolve => setImmediate(resolve)); assert.equal(f.get().phase, 'invite'); assert.deepEqual(f.navigation, []); assert.equal(f.calls[1].token, invite);
});
test('new links fence older preview responses and preserve the new capability through an expired-session handoff', async () => {
  const pending = deferred(); let count = 0, capturedToken = invite;
  const f = fixture({ capture: () => { f.handoffs.saveInvite(capturedToken); return 'captured-invite'; }, inspect: async token => { count++; return count === 1 ? pending.promise : Response.json({ ...preview, workspace_name: token }); } });
  f.handoffs.saveInvite(invite); const old = f.get().start();
  capturedToken = otherInvite; await f.get().start(); pending.resolve(Response.json({ ...preview, workspace_name: 'Stale' })); await old;
  assert.equal(f.get().preview.workspaceName, otherInvite); f.get().sessionExpired(); assert.equal(f.handoffs.readInvite().token, otherInvite); assert.deepEqual(f.navigation.at(-1), ['login', { expired: true }]);
});
test('late acceptance and delayed navigation cannot affect another account or a disposed page', async () => {
  const pending = deferred(); const f = fixture({ request: () => pending.promise }); f.handoffs.saveInvite(invite); await f.get().start(); const old = f.get().accept();
  f.selectAccount('account-b'); pending.resolve(Response.json({})); await old; assert.equal(f.get().phase, 'session-changed'); assert.deepEqual(f.navigation, []);
  const late = fixture(); late.handoffs.saveInvite(invite); await late.get().start(); await late.get().accept(); late.get().dispose(); late.advance(400); assert.deepEqual(late.navigation, []);
});
test('verification responses cannot clear a newer verification handoff after restart', async () => {
  const pending = deferred(); let count = 0;
  const f = fixture({ request: () => ++count === 1 ? pending.promise : Promise.resolve(Response.json({}, { status: 503 })) });
  f.handoffs.saveVerification(verification); const old = f.get().start(); const next = `fmve_${'D'.repeat(43)}`; f.handoffs.saveVerification(next); await f.get().start();
  pending.resolve(Response.json({})); await old; assert.equal(f.handoffs.readVerification().token, next); assert.equal(f.get().phase, 'verification-retry'); assert.deepEqual(f.navigation, []);
});
test('already-member response uses preview fallbacks and passes a workspace identifier as data', async () => {
  const f = fixture({ request: async () => Response.json({}, { status: 409 }) }); f.handoffs.saveInvite(invite); await f.get().start(); await f.get().accept();
  assert.equal(f.get().phase, 'already-member'); assert.equal(f.get().preview.workspaceName, 'Fixture'); f.get().enterWorkspace(); assert.deepEqual(f.navigation, [['files', 'ws']]);
});
test('only redacted recipient metadata enters presentation, while cancel clears all short-lived handoffs', async () => {
  const parsed = entry.parsePreview({ ...preview, email: 'private@example.test', recipient_hint: 'p***@example.test', kind: 'email', invited_by_display_name: '<img onerror=bad>' });
  assert.equal(parsed.isPublic, false); assert.equal(JSON.stringify(parsed).includes('private@example.test'), false); assert.equal(parsed.inviter, '<img onerror=bad>');
  const f = fixture(); f.handoffs.saveInvite(invite); f.handoffs.saveVerification(verification); f.get().back(); assert.equal(f.storage.values.size, 0); assert.deepEqual(f.navigation, [['files', undefined]]);
});

test('unavailable browser storage cannot turn a rejected capability into an in-memory login handoff', () => {
  const browser = Object.defineProperties({}, { sessionStorage: { get() { throw new Error('denied'); } }, localStorage: { get() { throw new Error('denied'); } } });
  const storage = entry.browserStorage('sessionStorage', browser), persistent = entry.browserStorage('localStorage', browser);
  const handoffs = entry.createEntryHandoffs(storage, persistent, () => 1000); let replaced;
  assert.equal(handoffs.capture({ pathname: '/invite/', search: '', hash: `#invite=${invite}` }, path => { replaced = path; }), 'rejected');
  assert.equal(replaced, '/invite/'); assert.equal(handoffs.readInvite(), null);
});
