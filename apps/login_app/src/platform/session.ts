import type { AccountSession } from '../features/auth/types';
const AUTH_STORAGE_KEY = 'figma.auth';
const ACCOUNTS_STORAGE_KEY = 'figma.accounts';
const EMAIL_VERIFICATION_NOTICE_SESSION_KEY = 'figma.email_verification_notice';
export function readStoredAuth(storage: Storage, persistent: Storage, now = Date.now()) {
  try {
    persistent.removeItem(AUTH_STORAGE_KEY);
    const parsed: unknown = JSON.parse(storage.getItem(AUTH_STORAGE_KEY) || 'null');
    if (parsed && typeof parsed === 'object' && 'access_token' in parsed && typeof parsed.access_token === 'string' && parsed.access_token
      && 'expires_at' in parsed && typeof parsed.expires_at === 'number' && Number.isFinite(parsed.expires_at) && parsed.expires_at > now) return parsed;
  } catch { /* Unavailable storage or malformed legacy record. */ }
  try { storage.removeItem(AUTH_STORAGE_KEY); } catch { /* No storage available. */ }
  return null;
}
export async function prepareSession(token: Record<string, unknown>, fetcher: typeof fetch, apiBase: string, signal: AbortSignal): Promise<AccountSession> {
  if (typeof token.access_token !== 'string' || !token.access_token || !Number.isFinite(Number(token.expires_in)) || Number(token.expires_in) <= 0) throw new Error('Invalid session response');
  const now = Date.now();
  let me: Record<string, unknown> = {};
  try {
    const response = await fetcher(`${apiBase}/v1/me`, { headers: { Authorization: `Bearer ${token.access_token}` }, signal });
    if (response.ok) { const value: unknown = await response.json(); if (value && typeof value === 'object' && !Array.isArray(value)) me = value as Record<string, unknown>; }
  } catch { if (signal.aborted) throw new DOMException('Aborted', 'AbortError'); }
  return { user_id: typeof me.id === 'string' ? me.id : null, email: typeof me.email === 'string' ? me.email : '', display_name: typeof me.display_name === 'string' ? me.display_name : '', avatar_url: typeof me.avatar_url === 'string' ? me.avatar_url : null, access_token: token.access_token, expires_at: now + Math.max(0, Number(token.expires_in) * 1000 - 30000), added_at: now, active: true };
}
export function commitSession(session: AccountSession, storage: Storage, persistent: Storage, addAccount: boolean) {
  try { persistent.removeItem(AUTH_STORAGE_KEY); persistent.removeItem(ACCOUNTS_STORAGE_KEY); } catch { /* Persistent storage may be disabled while tab storage works. */ }
  let accounts: AccountSession[] = [];
  try {
    const value: unknown = JSON.parse(storage.getItem(ACCOUNTS_STORAGE_KEY) || '[]');
    if (addAccount && Array.isArray(value)) accounts = value.filter((item): item is AccountSession => !!item && typeof item.access_token === 'string').map(item => ({
      // Copy only the supported account fields; never carry a legacy refresh token forward.
      user_id: typeof item.user_id === 'string' ? item.user_id : null, email: typeof item.email === 'string' ? item.email : '', display_name: typeof item.display_name === 'string' ? item.display_name : '', avatar_url: typeof item.avatar_url === 'string' ? item.avatar_url : null,
      access_token: item.access_token, expires_at: item.expires_at, added_at: item.added_at, active: false,
    })).filter(item => !session.user_id || item.user_id !== session.user_id);
  } catch { /* A malformed list must not prevent a fresh login. */ }
  accounts.push(session);
  const auth = JSON.stringify({ access_token: session.access_token, expires_at: session.expires_at });
  const previous = [ACCOUNTS_STORAGE_KEY, AUTH_STORAGE_KEY, 'figma.viewer.auth'].map(key => [key, storage.getItem(key)] as const);
  try {
    storage.setItem(ACCOUNTS_STORAGE_KEY, JSON.stringify(accounts));
    storage.setItem(AUTH_STORAGE_KEY, auth);
    storage.setItem('figma.viewer.auth', auth);
  } catch (error) {
    for (const [key, value] of previous) { try { if (value === null) storage.removeItem(key); else storage.setItem(key, value); } catch { /* Best-effort rollback when the browser refuses storage. */ } }
    throw error;
  }
}
export function storeVerificationNotice(storage: Storage, persistent: Storage, now = Date.now()) {
  try {
    persistent.removeItem(EMAIL_VERIFICATION_NOTICE_SESSION_KEY);
    storage.setItem(EMAIL_VERIFICATION_NOTICE_SESSION_KEY, JSON.stringify({ created_at: now, expires_at: now + 24 * 60 * 60 * 1000 }));
  } catch { /* The authenticated /invite/ page still offers verification. */ }
}
