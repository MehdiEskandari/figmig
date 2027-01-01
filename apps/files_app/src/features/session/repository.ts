import type { AccountSession, Credential, SessionStorage } from './types';
export const AUTH_STORAGE_KEY = 'figma.auth';
export const ACCOUNTS_STORAGE_KEY = 'figma.accounts';
export const VIEWER_AUTH_STORAGE_KEY = 'figma.viewer.auth';
const credentialKeys = [ACCOUNTS_STORAGE_KEY, AUTH_STORAGE_KEY, VIEWER_AUTH_STORAGE_KEY] as const;
const record = (value: unknown): Record<string, unknown> | null => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
export function accountIdentityKey(account: unknown): string {
  const item = record(account);
  return String(item?.user_id || item?.email || '').trim().toLowerCase();
}
export function accessTokenSubject(token: unknown): string {
  // Identity comparison only. Authorization and signature verification remain server-owned.
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return '';
    const claims: unknown = JSON.parse(atob(parts[1]!.replace(/-/g, '+').replace(/_/g, '/')));
    const sub = record(claims)?.sub;
    return typeof sub === 'string' ? sub : '';
  } catch { return ''; }
}
export function sanitizeCredential(value: unknown): Credential | null {
  const item = record(value);
  if (!item || typeof item.access_token !== 'string' || !item.access_token) return null;
  return { access_token: item.access_token, expires_at: typeof item.expires_at === 'number' && Number.isFinite(item.expires_at) ? item.expires_at : null };
}
export function sanitizeAccounts(value: unknown, now: number): AccountSession[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap(item => {
    const fields = record(item), auth = sanitizeCredential(item);
    if (!fields || !auth) return [];
    return [{ ...auth, user_id: typeof fields.user_id === 'string' ? fields.user_id : null,
      email: typeof fields.email === 'string' ? fields.email : '', display_name: typeof fields.display_name === 'string' ? fields.display_name : '',
      avatar_url: typeof fields.avatar_url === 'string' ? fields.avatar_url : null,
      added_at: typeof fields.added_at === 'number' && Number.isFinite(fields.added_at) ? fields.added_at : now, active: fields.active === true }];
  });
}
export function createSessionRepository(storage: SessionStorage, persistent: SessionStorage, now: () => number) {
  const parse = (key: string) => { try { return JSON.parse(storage.getItem(key) || 'null') as unknown; } catch { return null; } };
  const raw = () => sanitizeCredential(parse(AUTH_STORAGE_KEY));
  const accounts = () => sanitizeAccounts(parse(ACCOUNTS_STORAGE_KEY), now());
  const active = () => accounts().find(account => account.active) || null;
  function write(nextAccounts: AccountSession[] | null, nextAuth: Credential | null): boolean {
    let previous: readonly (readonly [string, string | null])[];
    try { previous = credentialKeys.map(key => [key, storage.getItem(key)] as const); } catch { return false; }
    try {
      if (nextAccounts === null) storage.removeItem(ACCOUNTS_STORAGE_KEY);
      else storage.setItem(ACCOUNTS_STORAGE_KEY, JSON.stringify(nextAccounts));
      for (const key of [AUTH_STORAGE_KEY, VIEWER_AUTH_STORAGE_KEY]) {
        if (nextAuth) storage.setItem(key, JSON.stringify(nextAuth)); else storage.removeItem(key);
      }
      return true;
    } catch {
      for (const [key, value] of previous) { try { if (value === null) storage.removeItem(key); else storage.setItem(key, value); } catch { /* Browser storage remains unavailable. */ } }
      return false;
    }
  }
  function purgePersistent() {
    for (const key of [AUTH_STORAGE_KEY, ACCOUNTS_STORAGE_KEY]) { try { persistent.removeItem(key); } catch { /* Disabled persistent storage. */ } }
  }
  function migrateLegacy() {
    try {
      const legacyAuth = sanitizeCredential(JSON.parse(persistent.getItem(AUTH_STORAGE_KEY) || 'null'));
      const legacyAccounts = sanitizeAccounts(JSON.parse(persistent.getItem(ACCOUNTS_STORAGE_KEY) || '[]'), now());
      const nextAuth = raw() || legacyAuth;
      const existing = parse(ACCOUNTS_STORAGE_KEY);
      const nextAccounts = Array.isArray(existing) ? accounts() : legacyAccounts;
      if (nextAuth || nextAccounts.length) write(nextAccounts, nextAuth);
    } catch { /* Malformed legacy material is discarded. */ }
    purgePersistent();
    try {
      const auth = raw();
      if (auth) storage.setItem(VIEWER_AUTH_STORAGE_KEY, JSON.stringify(auth)); else storage.removeItem(VIEWER_AUTH_STORAGE_KEY);
    } catch { /* Disabled tab storage. */ }
  }
  function save(value: unknown): boolean {
    const next = sanitizeAccounts(value, now());
    // A single tab has one selected account even if an old array was malformed.
    let selected = false;
    for (const item of next) { if (item.active && !selected) selected = true; else item.active = false; }
    return write(next, sanitizeCredential(next.find(item => item.active)));
  }
  function rotate(previousToken: string, auth: Credential): boolean {
    if (raw()?.access_token !== previousToken) return false;
    const next = accounts().map(item => item.active && item.access_token === previousToken ? { ...item, ...auth } : item);
    return write(next, auth);
  }
  function clear(): void {
    // Clearing must attempt every key even if the browser rejects one operation.
    for (const key of credentialKeys) { try { storage.removeItem(key); } catch { /* Disabled tab storage. */ } }
    purgePersistent();
  }
  return { raw, accounts, active, write, save, rotate, clear, migrateLegacy };
}
