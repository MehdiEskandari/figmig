export const OAUTH_RETURN_KEY = 'figma.oauth_return';
export const OAUTH_RETURN_TTL_MS = 10 * 60 * 1000;
const secretKeys = new Set(['access_token', 'refresh_token', 'token', 'invite', 'verify-email', 'verification', 'reset', 'code']);

/** A navigation hint only: OAuth and invitation credentials never enter this record. */
export function safeOAuthReturn(value: unknown, origin: string): string | null {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')
    || value.length > 4096 || /[\\\u0000-\u001f\u007f]/.test(value)) return null;
  try {
    const destination = new URL(value, origin);
    if (destination.origin !== origin || /^\/login(?:\/|$)/.test(destination.pathname)) return null;
    const fragment = new URLSearchParams(destination.hash.slice(1));
    if ([...destination.searchParams.keys(), ...fragment.keys()].some(key => secretKeys.has(key.toLowerCase()))) return null;
    if (/fmwi_|fmve_|#\/reset\//i.test(decodeURIComponent(value))) return null;
    return destination.pathname + destination.search + destination.hash;
  } catch { return null; }
}

export function createOAuthReturnHandoff(storage: Storage, persistent: Pick<Storage, 'removeItem'> | null, now = Date.now) {
  function clear() {
    try { storage.removeItem(OAUTH_RETURN_KEY); } catch { /* Unavailable tab storage. */ }
    try { persistent?.removeItem(OAUTH_RETURN_KEY); } catch { /* Never restore persistent handoffs. */ }
  }
  return {
    clear,
    save(destination: string, origin: string) {
      clear();
      const path = safeOAuthReturn(destination, origin), at = now();
      if (!path || !Number.isFinite(at)) return false;
      try {
        storage.setItem(OAUTH_RETURN_KEY, JSON.stringify({ destination: path, created_at: at, expires_at: at + OAUTH_RETURN_TTL_MS }));
        return true;
      } catch { clear(); return false; }
    },
    /** Call only after the Files ingress has committed and stripped an OAuth callback. */
    consume(origin: string, oauthCallback: boolean): string | null {
      if (!oauthCallback) return null;
      let raw: string | null = null;
      let consumed = false;
      try {
        raw = storage.getItem(OAUTH_RETURN_KEY);
        storage.removeItem(OAUTH_RETURN_KEY);
        consumed = storage.getItem(OAUTH_RETURN_KEY) === null;
      } catch { /* A handoff that cannot be consumed must not navigate. */ }
      try { persistent?.removeItem(OAUTH_RETURN_KEY); } catch { /* Never restore persistent handoffs. */ }
      if (!consumed || !raw || raw.length > 8192) return null;
      try {
        const record: unknown = JSON.parse(raw);
        if (!record || typeof record !== 'object' || Array.isArray(record)) return null;
        const { destination, created_at: created, expires_at: expires } = record as Record<string, unknown>;
        const at = now();
        if (typeof created !== 'number' || typeof expires !== 'number' || !Number.isFinite(created) || !Number.isFinite(expires) || !Number.isFinite(at)
          || created > at + 60_000 || expires <= at || expires <= created || expires - created > OAUTH_RETURN_TTL_MS) return null;
        return safeOAuthReturn(destination, origin);
      } catch { return null; }
    },
  };
}
