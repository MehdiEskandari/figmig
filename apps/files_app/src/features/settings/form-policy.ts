import type { SettingsDraft, SettingsFormModel } from './form-types';

export const tokenScopeGroups = [
  { label: 'Users', scopes: [['current_user:read', 'Read current user']] },
  { label: 'Files', scopes: [
    ['file_comments:read', 'Read comments'], ['file_comments:write', 'Write comments'],
    ['file_content:read', 'Read file content'], ['file_metadata:read', 'Read file metadata'], ['file_versions:read', 'Read file versions'],
  ] },
  { label: 'Design systems', scopes: [['library_assets:read', 'Read library assets'], ['library_content:read', 'Read library content'], ['team_library_content:read', 'Read team library content']] },
  { label: 'Development', scopes: [['file_dev_resources:read', 'Read dev resources'], ['file_dev_resources:write', 'Write dev resources']] },
  { label: 'Projects', scopes: [['projects:read', 'Read projects']] },
  { label: 'Webhooks', scopes: [['webhooks:read', 'Read webhooks'], ['webhooks:write', 'Write webhooks']] },
] as const;
export const tokenExpirations = [['1-day', '1 day', 1], ['7-days', '7 days', 7], ['30-days', '30 days', 30], ['60-days', '60 days', 60], ['90-days', '90 days', 90]] as const;
export const allowedScopes: ReadonlySet<string> = new Set(tokenScopeGroups.flatMap(group => group.scopes.map(([scope]) => scope)));
export function normalizeCode(value: string) {
  return value.replace(/[۰-۹٠-٩]/g, digit => String(digit.charCodeAt(0) - (digit >= '۰' ? 0x6f0 : 0x660)));
}
export function passwordHint(draft: SettingsDraft) {
  return draft.confirmPassword && draft.newPassword !== draft.confirmPassword ? "Passwords don't match"
    : draft.newPassword && draft.newPassword.length < 8 ? 'Use at least 8 characters' : '';
}
export function validSettingsDraft(model: SettingsFormModel, draft: SettingsDraft, emailSent: boolean) {
  switch (model.kind) {
    case 'community': return /^[A-Za-z0-9_]{1,15}$/.test(draft.handle.trim());
    case 'email': return emailSent ? /^\d{6}$/.test(draft.code)
      : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email.trim()) && !!draft.password
        && draft.email.trim().toLowerCase() !== model.email.trim().toLowerCase();
    case 'password': return !!draft.password && draft.newPassword.length >= 8 && draft.newPassword === draft.confirmPassword;
    case 'two-factor': return !!draft.password;
    case 'token': return !!draft.tokenName.trim() && draft.scopes.length > 0 && draft.scopes.every(scope => allowedScopes.has(scope)) && tokenExpirations.some(([key]) => key === draft.expiration);
  }
}
