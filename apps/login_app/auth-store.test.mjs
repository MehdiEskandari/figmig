import assert from 'node:assert/strict';
import test from 'node:test';
import { auth, fixture, fill, deferred, session, memoryStorage } from './test-auth-module.mjs';
const login = f => { f.get().setCredentialMode('email'); fill(f.get, { username: 'fixture@example.test', password: 'Password123!' }); };
test('password login waits for identity before publishing and preserves the document return', async () => {
  const pending = deferred(); const f = fixture({ prepareSession: () => pending.promise }); login(f); const request = f.get().submit(); await Promise.resolve();
  assert.equal(f.get().submitting, true); assert.equal(f.commits.length, 0); pending.resolve(session); await request;
  assert.deepEqual(f.navigations, ['/design/?doc=fixture']); assert.equal(f.commits.length, 1); assert.equal(f.get().password, '');
});
test('cancelling during identity lookup cannot write credentials, show errors, or navigate', async () => {
  const pending = deferred(); const f = fixture({ prepareSession: () => pending.promise }); login(f); const request = f.get().submit(); await Promise.resolve();
  f.get().setMode('signup'); f.get().setField('signupEmail', 'new@example.test'); pending.resolve(session); await request;
  assert.equal(f.commits.length, 0); assert.deepEqual(f.navigations, []); assert.equal(f.get().mode, 'signup'); assert.equal(f.get().signupEmail, 'new@example.test'); assert.equal(f.get().submitting, false); assert.equal(f.calls[0].signal.aborted, true);
});
test('deduplicated submission keeps the original credentials and freezes edits until completion', async () => {
  const pending = deferred(); const f = fixture({ prepareSession: () => pending.promise }); login(f); const request = f.get().submit(); await f.get().submit();
  f.get().setField('username', 'changed@example.test'); assert.equal(f.get().username, 'fixture@example.test'); assert.equal(f.calls.length, 1); pending.resolve(session); await request;
});
test('late failures and disposal cannot overwrite a new form', async () => {
  const pending = deferred(); const f = fixture({ request: () => pending.promise }); login(f); const request = f.get().submit(); f.get().setMode('forgot');
  pending.reject(new Error('offline')); await request; assert.equal(f.get().error, null); assert.equal(f.get().mode, 'forgot');
  f.get().dispose(); await f.get().submit(); assert.equal(f.get().submitting, false);
});
test('phone challenges normalize Persian digits, use a deadline cooldown and allow zero cooldown', async () => {
  let now = 1000, calls = 0; const f = fixture({ now: () => now, request: async (path, body) => { calls++; assert.equal(body.phone, '09123456789'); return { ok: true, status: 200, body: { challenge_token: 'challenge', resend_after: calls === 1 ? 60 : 0, dev_code: '123456' } }; } });
  f.get().setField('phone', '۰۹۱۲ ۳۴۵ ۶۷۸۹'); await f.get().submit(); assert.equal(f.get().mode, 'otp'); assert.equal(f.get().success, null); assert.equal(f.get().countdown, 60);
  now += 59000; f.get().tick(); assert.equal(f.get().countdown, 1); await f.get().resend(); assert.equal(calls, 1);
  now += 1000; f.get().tick(); await f.get().resend(); assert.equal(calls, 2); assert.equal(f.get().countdown, 0);
});
test('OTP and TOTP auto-submit six normalized digits once and require server challenges', async () => {
  const f = fixture({ request: async (path, body) => { f.calls.push({ path, body }); return { ok: true, status: 200, body: path.endsWith('/password') ? { totp_required: true, challenge_token: 'totp-challenge' } : {} }; } });
  login(f); await f.get().submit(); assert.equal(f.get().mode, 'totp_challenge'); assert.equal(f.commits.length, 0); assert.equal(f.get().password, '');
  f.get().setField('totpCode', '۱۲٣۴۵۶'); await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(f.calls[1].body, { challenge_token: 'totp-challenge', totp_code: '123456' }); assert.equal(f.commits.length, 1);
  const missing = fixture(); missing.get().setMode('otp'); missing.get().setField('otp', '123456'); await Promise.resolve(); assert.equal(missing.calls.length, 0); assert.equal(missing.get().error.key, 'errOtpExpired');
});
test('forgot password is non-enumerating and development secrets require an explicit local capability', async () => {
  for (const allowDevelopmentCodes of [false, true]) {
    const f = fixture({ allowDevelopmentCodes, request: async () => ({ ok: true, status: 200, body: { dev_token: '<secret>' } }) }); f.get().setMode('forgot'); f.get().setField('forgotEmail', 'missing@example.test'); await f.get().submit();
    assert.equal(f.get().success.key, 'forgotSuccess'); assert.equal(f.get().forgotDevToken, allowDevelopmentCodes ? '<secret>' : '');
    f.get().continueDevelopmentReset(); assert.equal(f.get().mode, allowDevelopmentCodes ? 'reset' : 'forgot');
    if (allowDevelopmentCodes) { assert.equal(f.get().resetToken, '<secret>'); assert.equal(f.get().forgotDevToken, ''); }
  }
});
test('phone service and password errors use recoverable localized feedback without committing', async () => {
  for (const [status, key] of [[429, 'errOtpRateLimited'], [400, 'errPhoneInvalid'], [503, 'errOtpSendFailed']]) {
    const f = fixture({ request: async () => ({ ok: false, status, body: {} }) }); f.get().setField('phone', '09123456789'); await f.get().submit(); assert.equal(f.get().error.key, key); assert.equal(f.get().submitting, false); assert.equal(f.commits.length, 0);
  }
});
test('all session exchange requests accept cookies and share abort signals; 204 and malformed bodies are safe', async () => {
  const calls = []; const api = auth.createAuthApi('https://api.example.test', async (url, init) => { calls.push({ url, init }); return new Response(null, { status: 204 }); });
  const controller = new AbortController();
  for (const path of ['password', 'signup', 'phone/verify', 'password/totp']) await api(`/v1/auth/${path}`, { value: 'fixture' }, controller.signal);
  for (const call of calls) { assert.equal(call.init.credentials, 'include'); assert.equal(call.init.signal, controller.signal); assert.equal(call.init.method, 'POST'); assert.deepEqual(JSON.parse(call.init.body), { value: 'fixture' }); }
});
test('session records are tab-scoped, mirror viewer identity, deduplicate accounts and discard refresh credentials', () => {
  const previous = { ...session, access_token: 'old-access', refresh_token: 'must-discard' };
  const storage = memoryStorage({ 'figma.accounts': JSON.stringify([previous, { ...previous, user_id: 'other' }]) });
  const persistent = memoryStorage({ 'figma.auth': 'legacy', 'figma.accounts': 'legacy' }); auth.commitSession(session, storage, persistent, true);
  const accounts = JSON.parse(storage.getItem('figma.accounts')); assert.equal(accounts.length, 2); assert.equal(accounts[0].active, false); assert.equal(accounts[1].active, true); assert.equal(JSON.stringify(accounts).includes('refresh_token'), false);
  assert.equal(storage.getItem('figma.auth'), storage.getItem('figma.viewer.auth')); assert.equal(persistent.values.size, 0);
  auth.storeVerificationNotice(storage, persistent, 1000); assert.deepEqual(JSON.parse(storage.getItem('figma.email_verification_notice')), { created_at: 1000, expires_at: 86401000 });
});
test('malformed, empty and expired cached sessions cannot auto-redirect; valid sessions remain tab-scoped', () => {
  for (const value of ['bad-json', '{}', '{"access_token":""}', JSON.stringify({ access_token: 'a', expires_at: 0 }), JSON.stringify({ access_token: 'a' })]) {
    const storage = memoryStorage({ 'figma.auth': value }); assert.equal(auth.readStoredAuth(storage, memoryStorage(), 1000), null); assert.equal(storage.getItem('figma.auth'), null);
  }
  const storage = memoryStorage({ 'figma.auth': JSON.stringify({ access_token: 'a', expires_at: 2000 }) }); assert.equal(auth.readStoredAuth(storage, memoryStorage(), 1000).access_token, 'a');
});
test('partial session storage failure restores the previous active account and viewer identity', () => {
  const storage = memoryStorage({ 'figma.auth': 'old-auth', 'figma.viewer.auth': 'old-viewer', 'figma.accounts': '[]' }); const write = storage.setItem;
  storage.setItem = (key, value) => { if (key === 'figma.viewer.auth' && value !== 'old-viewer') throw new Error('quota'); write(key, value); };
  assert.throws(() => auth.commitSession(session, storage, memoryStorage(), false), /quota/);
  assert.equal(storage.getItem('figma.auth'), 'old-auth'); assert.equal(storage.getItem('figma.viewer.auth'), 'old-viewer'); assert.equal(storage.getItem('figma.accounts'), '[]');
});
test('session preparation rejects malformed tokens and tolerates identity lookup failure without accepting a refresh token', async () => {
  const signal = new AbortController().signal;
  await assert.rejects(auth.prepareSession({}, fetch, '', signal), /Invalid session/);
  const next = await auth.prepareSession({ access_token: 'access', expires_in: 3600, refresh_token: 'secret' }, async () => { throw new Error('offline'); }, '', signal);
  assert.equal(next.access_token, 'access'); assert.equal(next.user_id, null); assert.equal('refresh_token' in next, false);
});
