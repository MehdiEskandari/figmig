const AUTH_STORAGE_KEY = 'figma.auth';
const ACCOUNTS_STORAGE_KEY = 'figma.accounts';
type TabAuth = { access_token: string; expires_at?: number };
export function accessTokenSubject(token: string) {
  try {
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[1]) return '';
    const claims = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof claims?.sub === 'string' ? claims.sub : '';
  } catch { return ''; }
}
export function createSessionClient({ storage, persistent, apiBase, fetcher, onExpired, now = Date.now }: {
  storage: Storage; persistent: Storage; apiBase: string; fetcher: typeof fetch; onExpired(): void; now?: () => number;
}) {
  const refreshInFlight = new Map<string, Promise<string | null>>();
  const lifetime = new AbortController();
  let disposed = false;
  function readAuth(): TabAuth | null {
    try {
      try { persistent.removeItem(AUTH_STORAGE_KEY); } catch { /* Persistent storage is never authoritative. */ }
      const value: unknown = JSON.parse(storage.getItem(AUTH_STORAGE_KEY) || 'null');
      if (value && typeof value === 'object' && 'access_token' in value && typeof value.access_token === 'string' && value.access_token) return value as TabAuth;
    } catch { /* An expired token remains available for the cookie refresh path. */ }
    return null;
  }
  const identity = () => { const token = readAuth()?.access_token; return token ? accessTokenSubject(token) || `token:${token}` : null; };
  function clearExpired(expected: string | undefined) {
    if (readAuth()?.access_token !== expected || disposed) throw new Error('session changed');
    for (const key of [AUTH_STORAGE_KEY, ACCOUNTS_STORAGE_KEY, 'figma.viewer.auth']) { try { storage.removeItem(key); } catch { /* Best effort. */ } }
    try { persistent.removeItem(AUTH_STORAGE_KEY); } catch { /* Best effort. */ }
    onExpired();
  }
  function refreshAccessToken(): Promise<string | null> {
    const previous = readAuth();
    if (!previous || disposed) return Promise.resolve(null);
    const key = previous.access_token;
    const shared = refreshInFlight.get(key); if (shared) return shared;
    const operation = Promise.resolve().then(async () => {
      try {
        if (disposed || readAuth()?.access_token !== key) return null;
        const response = await fetcher(`${apiBase}/v1/auth/refresh`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}), signal: lifetime.signal });
        if (!response.ok) return null;
        const token = await response.json() as Record<string, unknown>;
        const subject = accessTokenSubject(key);
        if (!subject || typeof token.access_token !== 'string' || accessTokenSubject(token.access_token) !== subject || !Number.isFinite(Number(token.expires_in)) || Number(token.expires_in) <= 0) return null;
        if (disposed || readAuth()?.access_token !== key) return null;
        const auth = { access_token: token.access_token, expires_at: now() + Math.max(0, Number(token.expires_in) * 1000 - 30000) };
        const previousViewer = storage.getItem('figma.viewer.auth');
        const previousAuth = storage.getItem(AUTH_STORAGE_KEY);
        try { storage.setItem(AUTH_STORAGE_KEY, JSON.stringify(auth)); storage.setItem('figma.viewer.auth', JSON.stringify(auth)); }
        catch (error) {
          try { if (previousAuth !== null) storage.setItem(AUTH_STORAGE_KEY, previousAuth); if (previousViewer === null) storage.removeItem('figma.viewer.auth'); else storage.setItem('figma.viewer.auth', previousViewer); } catch { /* Browser may refuse rollback too. */ }
          throw error;
        }
        try {
          const accounts: unknown = JSON.parse(storage.getItem(ACCOUNTS_STORAGE_KEY) || '[]');
          if (Array.isArray(accounts)) {
            const sanitized = accounts.filter(account => account && typeof account === 'object' && !Array.isArray(account))
              .map(({ refresh_token: _discard, ...account }) => account);
            const active = sanitized.findIndex(account => account.active);
            const record = sanitized[active];
            if (record && (record.access_token === key || typeof record.access_token === 'string' && accessTokenSubject(record.access_token) === subject)) {
              sanitized[active] = { ...record, ...auth };
            }
            storage.setItem(ACCOUNTS_STORAGE_KEY, JSON.stringify(sanitized));
          }
        } catch { /* Active tab credentials remain authoritative. */ }
        return auth.access_token;
      } catch { return null; }
      finally { if (refreshInFlight.get(key) === operation) refreshInFlight.delete(key); }
    });
    refreshInFlight.set(key, operation);
    return operation;
  }
  async function authFetch(path: string, init: RequestInit = {}) {
    const auth = readAuth();
    if (!auth) { clearExpired(undefined); throw new Error('not authenticated'); }
    const subject = accessTokenSubject(auth.access_token);
    const assertCurrent = () => {
      if (disposed || init.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const current = readAuth();
      if (!current || current.access_token !== auth.access_token && (!subject || accessTokenSubject(current.access_token) !== subject)) throw new Error('session changed');
      return current;
    };
    const send = (token: string) => {
      const headers = new Headers(init.headers); headers.set('Authorization', `Bearer ${token}`);
      if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
      return fetcher(`${apiBase}${path}`, { ...init, headers });
    };
    let requestToken = assertCurrent().access_token;
    let response = await send(requestToken);
    assertCurrent();
    if (response.status === 401) {
      const current = assertCurrent();
      const fresh = current.access_token !== requestToken ? current.access_token : await refreshAccessToken();
      assertCurrent();
      if (fresh) {
        if (readAuth()?.access_token !== fresh) throw new Error('session changed');
        requestToken = fresh; response = await send(fresh); assertCurrent();
      }
      if (response.status === 401) { clearExpired(requestToken); throw new Error('session expired'); }
    }
    return response;
  }
  return { readAuth, identity, refreshAccessToken, authFetch, dispose() { disposed = true; lifetime.abort(); } };
}
export type SessionClient = ReturnType<typeof createSessionClient>;
