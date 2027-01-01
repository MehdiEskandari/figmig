import assert from 'node:assert/strict';
import test from 'node:test';

import { emailProviderCanServeIdentityFlows } from './email-provider-policy.mjs';

test('log provider fails closed for public signup and email verification', () => {
  assert.equal(emailProviderCanServeIdentityFlows({ provider: 'log' }), true);
  assert.equal(emailProviderCanServeIdentityFlows({
    provider: 'log',
    publicSignupEnabled: true,
  }), false);
  assert.equal(emailProviderCanServeIdentityFlows({
    provider: 'log',
    emailVerificationEnabled: true,
  }), false);
});
test('external providers may serve enabled identity delivery flows', () => {
  for (const provider of ['smtp', 'sendgrid']) {
    assert.equal(emailProviderCanServeIdentityFlows({
      provider,
      publicSignupEnabled: true,
      emailVerificationEnabled: true,
    }), true);
  }
});
