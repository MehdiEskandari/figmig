export const PENDING_INVITE_SESSION_KEY = 'figma.pending_invite';
export const PENDING_EMAIL_VERIFICATION_SESSION_KEY = 'figma.pending_email_verification';
export const EMAIL_VERIFICATION_NOTICE_SESSION_KEY = 'figma.email_verification_notice';
export const HANDOFF_TTL_MS = 10 * 60 * 1000;
const NOTICE_TTL_MS = 24 * 60 * 60 * 1000;
const INVITE_PATTERN = /^fmwi_[A-Za-z0-9_-]{32,128}$/;
const VERIFICATION_PATTERN = /^fmve_[A-Za-z0-9_-]{43}$/;
export type SecretRecord = { token: string; created_at: number; expires_at: number };
export type CaptureResult = 'none' | 'rejected' | 'captured-invite' | 'captured-verification';
export function createEntryHandoffs(storage: Storage, persistent: Storage, now = Date.now) {
  function clear(key: string) {
    try { storage.removeItem(key); } catch { /* Browser storage can be unavailable. */ }
    try { persistent.removeItem(key); } catch { /* Never recover a persistent credential. */ }
  }
  function validTimes(record: Record<string, unknown>, ttl: number, at: number) {
    const created = record.created_at, expires = record.expires_at;
    return typeof created === 'number' && typeof expires === 'number' && Number.isFinite(created) && Number.isFinite(expires) && Number.isFinite(at)
      && created <= at + 60000 && expires - created > 0 && expires - created <= ttl && expires > at;
  }
  function read(key: string, pattern?: RegExp, consume = false, at = now()): SecretRecord | null {
    try {
      try { persistent.removeItem(key); } catch { /* Ignore an unavailable persistent store. */ }
      const raw = storage.getItem(key);
      if (consume) storage.removeItem(key);
      if (!raw) return null;
      const value: unknown = JSON.parse(raw);
      if (!value || typeof value !== 'object' || Array.isArray(value)) { clear(key); return null; }
      const record = value as Record<string, unknown>;
      if (!validTimes(record, pattern ? HANDOFF_TTL_MS : NOTICE_TTL_MS, at) || (pattern && (typeof record.token !== 'string' || !pattern.test(record.token)))) { clear(key); return null; }
      return { token: typeof record.token === 'string' ? record.token : '', created_at: record.created_at as number, expires_at: record.expires_at as number };
    } catch { clear(key); return null; }
  }
  function write(key: string, pattern: RegExp, record: SecretRecord, at = now()) {
    clear(key);
    if (!pattern.test(record.token) || !validTimes(record, HANDOFF_TTL_MS, at)) return false;
    try { storage.setItem(key, JSON.stringify(record)); return true; } catch { clear(key); return false; }
  }
  function save(key: string, pattern: RegExp, raw: string, at = now()) {
    return write(key, pattern, { token: raw.trim(), created_at: at, expires_at: at + HANDOFF_TTL_MS }, at);
  }
  const api = {
    clearInvite: () => clear(PENDING_INVITE_SESSION_KEY),
    clearVerification: () => clear(PENDING_EMAIL_VERIFICATION_SESSION_KEY),
    clearNotice: () => clear(EMAIL_VERIFICATION_NOTICE_SESSION_KEY),
    readInvite: (consume = false, at = now()) => read(PENDING_INVITE_SESSION_KEY, INVITE_PATTERN, consume, at),
    readVerification: (at = now()) => read(PENDING_EMAIL_VERIFICATION_SESSION_KEY, VERIFICATION_PATTERN, false, at),
    readNotice: (at = now()) => read(EMAIL_VERIFICATION_NOTICE_SESSION_KEY, undefined, false, at),
    saveInvite: (token: string, at = now()) => save(PENDING_INVITE_SESSION_KEY, INVITE_PATTERN, token, at),
    saveVerification: (token: string, at = now()) => save(PENDING_EMAIL_VERIFICATION_SESSION_KEY, VERIFICATION_PATTERN, token, at),
    restoreInvite: (record: SecretRecord) => write(PENDING_INVITE_SESSION_KEY, INVITE_PATTERN, record),
    capture(location: Pick<Location, 'pathname' | 'search' | 'hash'>, replace: (path: string) => void): CaptureResult {
      const path = location.pathname, query = new URLSearchParams(location.search), hash = location.hash;
      const legacyPath = /^\/invite\/[^/]+\/?$/.test(path);
      const legacyQuery = ['token', 'invite', 'verify-email', 'verification'].some(key => query.has(key));
      const legacyHash = /^#\/?(?:fmwi_|fmve_)[A-Za-z0-9_-]+$/.test(hash);
      const reject = () => { api.clearInvite(); api.clearVerification(); return 'rejected' as const; };
      if (legacyPath || legacyQuery || legacyHash) {
        try { replace('/invite/'); } catch { /* Reject without sending the credential anywhere. */ }
        return reject();
      }
      const fragment = new URLSearchParams(hash.replace(/^#/, ''));
      const invites = fragment.getAll('invite'), verifications = fragment.getAll('verify-email');
      if (!invites.length && !verifications.length) return 'none';
      fragment.delete('invite'); fragment.delete('verify-email');
      try { replace(`${path}${location.search}${fragment.size ? `#${fragment}` : ''}`); }
      catch { return reject(); }
      if (invites.length > 1 || verifications.length > 1 || invites.length && verifications.length) return reject();
      if (verifications.length === 1) return api.saveVerification(verifications[0] || '') ? 'captured-verification' : reject();
      return api.saveInvite(invites[0] || '') ? 'captured-invite' : reject();
    },
  };
  return api;
}
export type EntryHandoffs = ReturnType<typeof createEntryHandoffs>;
