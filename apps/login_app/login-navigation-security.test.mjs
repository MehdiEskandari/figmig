import assert from 'node:assert/strict';
import test from 'node:test';
import { auth } from './test-auth-module.mjs';
const loginAt = path => new URL(path, 'https://app.figmig.test');
test('login return preserves a same-origin document route, query, and selection', () => {
  const path = '/design/?doc=example&node-id=1%3A2#canvas';
  assert.equal(auth.safeReturnPath(loginAt(`/login/?return=${encodeURIComponent(path)}`)), path);
});
test('login return rejects authority syntax after browser URL normalization', () => {
  for (const path of ['//outside.test', '/\\outside.test', '/\t/outside.test', '/\r/outside.test', '/\n/outside.test', 'https://outside.test', 'javascript:alert(1)']) {
    assert.equal(auth.safeReturnPath(loginAt(`/login/?return=${encodeURIComponent(path)}`)), '/files/', `unsafe return ${JSON.stringify(path)}`);
  }
});
test('malformed reset fragments render an invalid-link view without breaking login startup', () => {
  assert.deepEqual(auth.parseInitialView(loginAt('/login/#/reset/%E0%A4%A')), { mode: 'reset', token: '' });
});
test('reset credentials are captured from old links and stripped while return and language survive', () => {
  const location = loginAt('/login/?lang=fa&return=%2Fdesign%2F&reset=secret#/reset/fragment-secret');
  assert.equal(auth.parseInitialView(location).token, 'fragment-secret');
  assert.equal(auth.cleanResetLocation(location), '/login/?lang=fa&return=%2Fdesign%2F');
  assert.equal(auth.parseInitialView(loginAt('/login/?reset=legacy-secret')).token, 'legacy-secret');
});
