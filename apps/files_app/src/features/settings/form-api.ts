import { tokenExpirations } from './form-policy';
import type { SettingsDraft, SettingsFormHost, SettingsFormModel, SettingsFormResult } from './form-types';

// Only JSON requests cross this seam. Drafts and confirmation fields never
// enter storage, navigation, legacy form state, or unrelated API payloads.
export async function submitSettingsForm(request: SettingsFormHost['request'], model: SettingsFormModel, draft: SettingsDraft, emailSent: boolean, signal: AbortSignal, now: number): Promise<SettingsFormResult | { kind: 'email-code-sent' }> {
  let url: string; let method = 'POST'; let body: Record<string, unknown>;
  switch (model.kind) {
    case 'community': url = '/v1/me/community-profile'; body = { handle: draft.handle.trim() }; break;
    case 'email': url = emailSent ? '/v1/me/email-change/confirm' : '/v1/me/email-change'; body = emailSent ? { code: draft.code } : { email: draft.email.trim().toLowerCase(), current_password: draft.password }; break;
    case 'password': url = '/v1/me/password'; body = { current_password: draft.password, new_password: draft.newPassword }; break;
    case 'two-factor': url = model.twoFactorAction === 'disable' ? '/v1/auth/2fa' : '/v1/auth/2fa/setup'; method = model.twoFactorAction === 'disable' ? 'DELETE' : 'POST'; body = { current_password: draft.password }; break;
    case 'token': {
      const days = tokenExpirations.find(([key]) => key === draft.expiration)?.[2];
      if (!days) throw new Error('Choose a valid expiration');
      url = '/v1/auth/tokens'; body = { name: draft.tokenName.trim(), scopes: [...draft.scopes], expires_at: new Date(now + days * 86400000).toISOString() }; break;
    }
  }
  const response = await request(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  const data = await response.json().catch(() => ({})) as Record<string, unknown> | null;
  if (!response.ok) throw new Error(response.status === 401 && (data?.code === 'invalid_credentials' || model.kind === 'password') ? 'Current password is incorrect'
    : typeof data?.message === 'string' && data.message ? data.message : 'Could not save changes. Try again.');
  switch (model.kind) {
    case 'email': return emailSent ? { kind: 'email', email: draft.email.trim().toLowerCase() } : { kind: 'email-code-sent' };
    case 'password': return { kind: 'password' };
    case 'community': {
      if (typeof data?.handle !== 'string' || !/^[A-Za-z0-9_]{1,15}$/.test(data.handle)) throw new Error('The profile response was invalid. Reopen Community to check your profile.');
      return { kind: 'community', profile: { handle: data.handle, display_name: typeof data.display_name === 'string' ? data.display_name : '', avatar_url: typeof data.avatar_url === 'string' ? data.avatar_url : null } };
    }
    case 'two-factor': {
      if (model.twoFactorAction === 'disable') return { kind: 'two-factor', action: 'disable' };
      if (typeof data?.secret !== 'string' || !data.secret || typeof data.uri !== 'string') throw new Error('Could not read two-factor setup. Try again.');
      return { kind: 'two-factor', action: 'enable', secret: data.secret, uri: data.uri, qr: typeof data.qr_png_base64 === 'string' ? `data:image/png;base64,${data.qr_png_base64}` : '' };
    }
    case 'token': {
      if (typeof data?.id !== 'string' || typeof data.name !== 'string' || typeof data.secret !== 'string' || !data.secret || typeof data.token_prefix !== 'string' || typeof data.created_at !== 'string') throw new Error('Could not read the new token. Check your tokens before creating another.');
      return { kind: 'token', token: { id: data.id, name: data.name, secret: data.secret, token_prefix: data.token_prefix, created_at: data.created_at, expires_at: typeof data.expires_at === 'string' ? data.expires_at : null } };
    }
  }
}
