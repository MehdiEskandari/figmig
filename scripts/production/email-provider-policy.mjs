export function emailProviderCanServeIdentityFlows({
  provider,
  publicSignupEnabled = false,
  emailVerificationEnabled = false,
} = {}) {
  const normalizedProvider = String(provider || 'log').trim().toLowerCase();
  const identityDeliveryActive = Boolean(publicSignupEnabled || emailVerificationEnabled);
  return !identityDeliveryActive || normalizedProvider === 'smtp' || normalizedProvider === 'sendgrid';
}
