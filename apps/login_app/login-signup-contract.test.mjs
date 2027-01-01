import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { fixture, fill } from './test-auth-module.mjs';
function signup() { const f = fixture(); f.get().setMode('signup'); fill(f.get, { signupEmail: 'fixture@example.test' }); return f; }
test('signup has a separate email step and sends only validated identity fields', async () => {
  const f = signup(); await f.get().submit(); assert.equal(f.get().mode, 'signup_details'); assert.equal(f.calls.length, 0);
  fill(f.get, { signupDisplayName: ' Fixture ', signupPassword: 'Password123!', signupConfirmPassword: 'Password123!' }); await f.get().submit();
  assert.deepEqual(f.calls.map(c => [c.path, c.body]), [['/v1/auth/signup', { email: 'fixture@example.test', password: 'Password123!', display_name: 'Fixture' }]]);
  assert.equal(f.commits.length, 1); assert.equal(f.notices.length, 1); assert.deepEqual(f.navigations, ['/invite/']);
});
test('signup confirmation mismatch and short password cannot send API requests, including native form submission', async () => {
  const f = signup(); await f.get().submit(); fill(f.get, { signupDisplayName: 'Fixture', signupPassword: 'Password123!', signupConfirmPassword: 'Different123!' });
  await f.get().submit(); assert.equal(f.get().error.key, 'passwordsMismatch'); assert.equal(f.calls.length, 0);
  fill(f.get, { signupPassword: 'Short1', signupConfirmPassword: 'Short1' }); await f.get().submit(); assert.equal(f.get().error.key, 'errPasswordShort'); assert.equal(f.calls.length, 0);
});
test('reset confirmation rejects mismatch before request and consumes its token on success', async () => {
  let cleaned = 0; const f = fixture({ clearResetLocation() { cleaned++; } }, { mode: 'reset', token: 'fixture-reset' });
  fill(f.get, { resetPassword: 'Password123!', resetConfirmPassword: 'Different123!' }); await f.get().submit(); assert.equal(f.get().error.key, 'passwordsMismatch'); assert.equal(f.calls.length, 0);
  fill(f.get, { resetConfirmPassword: 'Password123!' }); await f.get().submit(); assert.equal(f.get().mode, 'username'); assert.equal(f.get().resetToken, ''); assert.equal(cleaned, 1); assert.equal(f.get().toast.key, 'resetToast');
  assert.deepEqual(f.calls[0].body, { token: 'fixture-reset', new_password: 'Password123!' }); assert.equal(f.commits.length, 0);
});
test('dynamic heading, live feedback and password confirmation semantics are owned by React', async () => {
  const [template, form, fields] = await Promise.all(['components/templates/AuthTemplate.tsx', 'components/organisms/AuthForm.tsx', 'components/molecules/PasswordFields.tsx'].map(file => readFile(new URL(`src/${file}`, import.meta.url), 'utf8')));
  assert.match(template, /aria-labelledby="login-main-title"/); assert.match(template, /<h1[^>]*id="login-main-title"/);
  assert.match(form, /role="alert" aria-live="assertive"/); assert.match(form, /role="status" aria-live="polite"/);
  assert.match(fields, /aria-invalid=\{mismatch/); assert.match(fields, /role="status" aria-live="polite"/);
});
