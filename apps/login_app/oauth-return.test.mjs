import test from 'node:test';
import assert from 'node:assert/strict';
import { auth, fixture, fill, deferred, session, memoryStorage } from './test-auth-module.mjs';
const origin = 'https://app.figmig.test';

test('OAuth return preserves safe route/query/hash once after an actual callback only', () => {
  const storage = memoryStorage({ 'figma.pending_invite': 'invite-handoff', 'figma.pending_email_verification': 'verification-handoff' });
  const persistent = memoryStorage({ [auth.OAUTH_RETURN_KEY]: 'legacy' });
  const handoff = auth.createOAuthReturnHandoff(storage, persistent, () => 1000);
  const destination = '/design/?doc=opaque%3Aid&node-id=1%3A2#canvas';
  assert.equal(handoff.save(destination, origin), true);
  assert.equal(persistent.getItem(auth.OAUTH_RETURN_KEY), null);
  assert.equal(handoff.consume(origin, false), null);
  assert.ok(storage.getItem(auth.OAUTH_RETURN_KEY));
  assert.equal(handoff.consume(origin, true), destination);
  assert.equal(handoff.consume(origin, true), null);
  assert.equal(storage.getItem('figma.pending_invite'), 'invite-handoff');
  assert.equal(storage.getItem('figma.pending_email_verification'), 'verification-handoff');
});

test('OAuth return rejects external, credential-bearing, oversized and Login-loop destinations', () => {
  for (const path of ['//external.test/', '/\\external.test', '/\n/external.test', 'https://external.test/', '/login/?return=%2Finvite%2F',
    '/files/?access_token=secret', '/invite/#invite=fmwi_secret', '/invite/#verify-email=fmve_secret', '/login/#/reset/secret', '/files/?token=secret', '/invite/fmwi_secret', `/files/?q=${'x'.repeat(4096)}`]) {
    assert.equal(auth.safeOAuthReturn(path, origin), null, path.slice(0, 80));
  }
  for (const path of ['/files/#drafts', '/files/?workspace=ws%2Fopaque#all-projects', '/invite/']) assert.equal(auth.safeOAuthReturn(path, origin), path);
});

test('OAuth return is expiring, immutable on read and never recovered from persistent storage', () => {
  let now = 1000;
  const storage = memoryStorage(), persistent = memoryStorage();
  const handoff = auth.createOAuthReturnHandoff(storage, persistent, () => now);
  handoff.save('/invite/', origin); const original = storage.getItem(auth.OAUTH_RETURN_KEY);
  now += 1000; handoff.consume(origin, false); assert.equal(storage.getItem(auth.OAUTH_RETURN_KEY), original);
  now += auth.OAUTH_RETURN_TTL_MS; assert.equal(handoff.consume(origin, true), null);
  persistent.setItem(auth.OAUTH_RETURN_KEY, original); assert.equal(handoff.consume(origin, true), null); assert.equal(persistent.getItem(auth.OAUTH_RETURN_KEY), null);
  for (const record of [{ destination: '/files/', created_at: now + 60001, expires_at: now + 120000 },
    { destination: '/files/', created_at: now, expires_at: now + auth.OAUTH_RETURN_TTL_MS + 1 },
    { destination: '/files/', created_at: now, expires_at: now }, { destination: '/files/' }, []]) {
    storage.setItem(auth.OAUTH_RETURN_KEY, JSON.stringify(record)); assert.equal(handoff.consume(origin, true), null);
  }
});

test('OAuth return fails closed when storage cannot save or consume the record', () => {
  const storage = memoryStorage(), handoff = auth.createOAuthReturnHandoff(storage, memoryStorage(), () => 1000);
  handoff.save('/invite/', origin); storage.removeItem = () => { throw new Error('denied'); };
  assert.equal(handoff.consume(origin, true), null);
  storage.setItem = () => { throw new Error('denied'); }; assert.equal(handoff.save('/files/', origin), false);
});
test('optional persistent storage failure cannot prevent a tab-scoped OAuth return', () => {
  for (const persistent of [null, { removeItem() { throw new Error('Unavailable persistent storage'); } }]) {
    const handoff = auth.createOAuthReturnHandoff(memoryStorage(), persistent, () => 1000);
    assert.equal(handoff.save('/invite/', origin), true);
    assert.equal(handoff.consume(origin, true), '/invite/');
  }
});

test('OAuth departure cancels a pending login and clears secrets without disabling a restored form', async () => {
  const pending = deferred(), f = fixture({ prepareSession: () => pending.promise });
  f.get().setCredentialMode('email'); fill(f.get, { username: 'fixture@example.test', password: 'Password123!' });
  const old = f.get().submit(); await Promise.resolve();
  const storage = memoryStorage(), navigations = [], handoff = auth.createOAuthReturnHandoff(storage, memoryStorage(), () => 1000);
  auth.startOAuth('google', { store: f.store, handoff, returnPath: '/invite/', origin, apiBase: origin, navigate: url => navigations.push(url) });
  pending.resolve(session); await old;
  assert.equal(f.calls[0].signal.aborted, true); assert.equal(f.get().password, ''); assert.equal(f.commits.length, 0);
  assert.deepEqual(navigations, [`${origin}/v1/auth/oauth/google/start`]); assert.equal(handoff.consume(origin, true), '/invite/');
  f.get().setField('password', 'NewPassword123!'); assert.equal(f.get().password, 'NewPassword123!');
  await f.get().submit(); assert.equal(f.commits.length, 1);
});

test('OAuth storage failure keeps a usable localized form without provider navigation', () => {
  const f = fixture(), navigations = [], storage = memoryStorage();
  storage.setItem = () => { throw new Error('denied'); };
  auth.startOAuth('github', { store: f.store, handoff: auth.createOAuthReturnHandoff(storage, memoryStorage()), returnPath: '/files/', origin, apiBase: origin, navigate: url => navigations.push(url) });
  assert.deepEqual(navigations, []); assert.equal(f.get().error.key, 'errSessionStorage');
  f.get().setField('phone', '09123456789'); assert.equal(f.get().phone, '09123456789');
});
