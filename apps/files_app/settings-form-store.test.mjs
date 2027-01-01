import test from 'node:test';
import assert from 'node:assert/strict';
import { settingsHarness } from './test-settings-module.mjs';
const deferred = () => { let resolve, reject; const promise = new Promise((ok, no) => { resolve = ok; reject = no; }); return { promise, resolve, reject }; };

test('email change validates, normalizes and freezes the destination after sending a code', async () => {
  const h = settingsHarness(); h.open('email');
  h.edit({ email: 'OLD@EXAMPLE.TEST', password: 'current' }); await h.store.getState().submit(); assert.equal(h.requests.length, 0);
  h.edit({ email: ' New@Example.test ' }); await h.store.getState().submit();
  assert.deepEqual(JSON.parse(h.requests[0].body), { email: 'new@example.test', current_password: 'current' });
  assert.equal(h.store.getState().emailSent, true); assert.equal(h.store.getState().draft.password, '');
  h.edit({ email: 'attacker@example.test', code: '۱۲٣۴۵۶' });
  await h.store.getState().submit();
  assert.equal(h.requests[1].url, '/v1/me/email-change/confirm'); assert.deepEqual(JSON.parse(h.requests[1].body), { code: '123456' });
  assert.deepEqual(h.commits, [{ kind: 'email', email: 'new@example.test' }]); assert.equal(h.store.getState().model, null);
  assert.equal(h.store.getState().draft.code, '');
});
test('rejected email verification retains the pending destination and allows retry', async () => {
  let count = 0; const h = settingsHarness(async () => ++count === 2 ? Response.json({ message: 'Wrong code' }, { status: 400 }) : Response.json({}));
  h.open('email'); h.edit({ email: 'new@example.test', password: 'current' }); await h.store.getState().submit();
  h.edit({ code: '123456' }); await h.store.getState().submit();
  assert.equal(h.store.getState().error, 'Wrong code'); assert.equal(h.store.getState().emailSent, true); assert.equal(h.commits.length, 0);
  h.edit({ code: '654321' }); await h.store.getState().submit(); assert.equal(h.commits.length, 1);
});
test('password validation never sends confirmation and scrubs secrets after success', async () => {
  const h = settingsHarness(); h.open('password');
  h.edit({ password: 'old', newPassword: 'long-enough', confirmPassword: 'different' }); await h.store.getState().submit(); assert.equal(h.requests.length, 0);
  h.edit({ confirmPassword: 'long-enough' }); await h.store.getState().submit();
  assert.deepEqual(JSON.parse(h.requests[0].body), { current_password: 'old', new_password: 'long-enough' });
  assert.deepEqual(h.commits, [{ kind: 'password' }]); assert.equal(h.store.getState().draft.newPassword, '');
});
test('password server error leaves the form available for correction', async () => {
  const h = settingsHarness(async () => new Response('', { status: 401 })); h.open('password');
  h.edit({ password: 'wrong', newPassword: 'long-enough', confirmPassword: 'long-enough' }); await h.store.getState().submit();
  assert.equal(h.store.getState().error, 'Current password is incorrect'); assert.equal(h.store.getState().busy, false); assert.equal(h.commits.length, 0);
});
test('token creation snapshots chosen scopes and expiration and commits the server metadata', async () => {
  const token = { id: 'pat', name: 'Canonical token', secret: 'once-only', token_prefix: 'prefix', created_at: '2030-01-01T00:00:00Z', expires_at: '2030-01-31T00:00:00Z' };
  const h = settingsHarness(async () => Response.json(token)); h.open('token');
  h.edit({ tokenName: ' Read only ', expiration: '30-days' }); h.store.getState().toggleScope('invalid:scope'); await h.store.getState().submit(); assert.equal(h.requests.length, 0);
  h.store.getState().toggleScope('file_content:read'); await h.store.getState().submit();
  assert.deepEqual(JSON.parse(h.requests[0].body), { name: 'Read only', scopes: ['file_content:read'], expires_at: '2030-01-31T00:00:00.000Z' });
  assert.deepEqual(h.commits, [{ kind: 'token', token }]); assert.equal(JSON.stringify(h.store.getState()).includes('once-only'), false);
});
test('malformed successful responses never invent a community profile, setup secret or token', async () => {
  for (const kind of ['community', 'two-factor', 'token']) {
    const h = settingsHarness(); h.open(kind); h.edit({ handle: 'valid', password: 'current', tokenName: 'Token' }); h.store.getState().toggleScope('file_content:read');
    await h.store.getState().submit(); assert.equal(h.commits.length, 0); assert.ok(h.store.getState().error); assert.equal(h.store.getState().busy, false);
  }
});
test('2FA enable transfers only the returned setup and disable clears it through a distinct result', async () => {
  const h = settingsHarness(async () => Response.json({ secret: 'setup', uri: 'otpauth://totp/test', qr_png_base64: 'image' }));
  h.open('two-factor'); h.edit({ password: 'current' }); await h.store.getState().submit();
  assert.equal(h.requests[0].url, '/v1/auth/2fa/setup'); assert.deepEqual(h.commits[0], { kind: 'two-factor', action: 'enable', secret: 'setup', uri: 'otpauth://totp/test', qr: 'data:image/png;base64,image' });
  h.open('two-factor', { twoFactorAction: 'disable' }); h.edit({ password: 'current' }); await h.store.getState().submit();
  assert.equal(h.requests[1].method, 'DELETE'); assert.equal(h.requests[1].url, '/v1/auth/2fa'); assert.deepEqual(h.commits[1], { kind: 'two-factor', action: 'disable' });
});
test('in-flight submits are deduplicated and input, scope and ordinary close cannot change the request', async () => {
  const d = deferred(); const h = settingsHarness(() => d.promise); h.open('community'); h.edit({ handle: 'first' });
  const pending = h.store.getState().submit(); await h.store.getState().submit(); h.edit({ handle: 'second' });
  assert.equal(h.store.getState().close(), false); assert.equal(h.requests.length, 1); assert.equal(h.store.getState().draft.handle, 'first');
  d.resolve(Response.json({ handle: 'first' })); await pending; assert.equal(h.commits.length, 1);
});
test('replacing a form aborts the request and fences even a transport that ignores abort', async () => {
  const d = deferred(); const h = settingsHarness(() => d.promise); h.open('community'); h.edit({ handle: 'first' });
  const pending = h.store.getState().submit(); h.open('password'); h.edit({ password: 'new-draft' });
  assert.equal(h.requests[0].signal.aborted, true); d.resolve(Response.json({ handle: 'first' })); await pending;
  assert.equal(h.commits.length, 0); assert.equal(h.dismissals.length, 0); assert.equal(h.store.getState().draft.password, 'new-draft');
});
test('replaced request failures cannot overwrite the new form', async () => {
  const d = deferred(); const h = settingsHarness(() => d.promise); h.open('community'); h.edit({ handle: 'first' });
  const pending = h.store.getState().submit(); h.open('email'); d.reject(new Error('Old failure')); await pending;
  assert.equal(h.store.getState().error, ''); assert.equal(h.store.getState().model.kind, 'email');
});
test('identity is required before submission and checked again after response parsing', async () => {
  const h = settingsHarness(); h.open('community'); h.edit({ handle: 'first' }); h.identity('account-b'); await h.store.getState().submit();
  assert.equal(h.requests.length, 0); assert.equal(h.dismissals[0].reason, 'identity');
  const d = deferred(); const other = settingsHarness(async () => ({ ok: true, json: () => d.promise })); other.open('community'); other.edit({ handle: 'first' });
  const pending = other.store.getState().submit(); await Promise.resolve(); other.identity(''); d.resolve({ handle: 'first' }); await pending;
  assert.equal(other.commits.length, 0); assert.equal(other.store.getState().model, null); assert.equal(other.dismissals[0].reason, 'identity');
});
test('forced close clears all secrets immediately and ignores the late result', async () => {
  const d = deferred(); const h = settingsHarness(() => d.promise); h.open('password'); h.edit({ password: 'secret', newPassword: 'long-secret', confirmPassword: 'long-secret' });
  const pending = h.store.getState().submit(); assert.equal(h.store.getState().close(true), true);
  assert.equal(JSON.stringify(h.store.getState()).includes('secret'), false); assert.equal(h.requests[0].signal.aborted, true);
  d.resolve(Response.json({})); await pending; assert.equal(h.commits.length, 0);
});
