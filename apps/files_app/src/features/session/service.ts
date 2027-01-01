import { accessTokenSubject, accountIdentityKey, createSessionRepository } from './repository';
import type { AccountSession, FilesSessionHost, PublicAccount, RequestPolicy, SessionCapture, SessionSnapshot } from './types';

export function createFilesSession(host: FilesSessionHost) {
  const now = host.now || Date.now;
  const repository = createSessionRepository(host.storage, host.persistent, now);
  repository.migrateLegacy();
  let disposed = false, epoch = 0, opaqueSequence = 0, observedToken = '';
  let current: SessionSnapshot = Object.freeze({ epoch, identity: '', authenticated: false, account: null });
  const listeners = new Set<(snapshot: SessionSnapshot) => void>();
  let lifetime = new AbortController();
  const refreshes = new Map<string, Promise<string | null>>();
  let assetOperation: Promise<boolean> | null = null, assetTimer: unknown = null;
  const schedule = host.schedule || ((callback: () => void, delay: number) => setTimeout(callback, delay));
  const cancel = host.cancel || (handle => clearTimeout(handle as ReturnType<typeof setTimeout>));
  function retireLifetime() {
    lifetime.abort(); lifetime = new AbortController();
    refreshes.clear(); assetOperation = null;
    if (assetTimer !== null) cancel(assetTimer);
    assetTimer = null;
  }
  function publish(next: SessionSnapshot) {
    if (next.epoch === current.epoch && next.identity === current.identity && next.authenticated === current.authenticated
      && JSON.stringify(next.account) === JSON.stringify(current.account)) return current;
    current = Object.freeze(next);
    for (const listener of listeners) { try { listener(current); } catch (error) { host.warn?.('files_app: session subscriber failed', error); } }
    return current;
  }
  function sync(forceEpoch = false): SessionSnapshot {
    if (disposed) return current;
    const auth = repository.raw(), account = repository.active();
    const token = auth?.access_token || '';
    const subject = accessTokenSubject(token);
    const previousSubject = accessTokenSubject(observedToken);
    const sameIdentity = !!token && !!observedToken && (token === observedToken || (!!subject && subject === previousSubject));
    const identity = !token ? '' : sameIdentity && !forceEpoch ? current.identity : subject || accountIdentityKey(account) || `session-${++opaqueSequence}`;
    if (forceEpoch || identity !== current.identity || (!!token !== current.authenticated)) { epoch++; retireLifetime(); }
    observedToken = token;
    const publicAccount: PublicAccount | null = account && account.access_token === token ? Object.freeze({ user_id: account.user_id, email: account.email, display_name: account.display_name, avatar_url: account.avatar_url }) : null;
    return publish({ epoch, identity, authenticated: !!token, account: publicAccount });
  }
  const snapshot = () => sync();
  const capture = (): SessionCapture => { const value = sync(); return Object.freeze({ epoch: value.epoch, identity: value.identity }); };
  const isCurrent = (ticket: SessionCapture) => { const value = sync(); return !disposed && ticket.epoch === value.epoch && ticket.identity === value.identity; };
  function assertCurrent(ticket: SessionCapture) { if (!isCurrent(ticket)) throw new Error('session changed'); }
  function raw() { sync(); return disposed ? null : repository.raw(); }
  function usable() { const auth = raw(); return auth && !(typeof auth.expires_at === 'number' && auth.expires_at < now()) ? auth : null; }
  function clear(ticket?: SessionCapture) {
    if (disposed || (ticket && !isCurrent(ticket))) return false;
    repository.clear(); host.clearPendingInvite(); sync(true); return true;
  }
  function saveAccounts(value: unknown, ticket?: SessionCapture, metadataOnly = false) {
    if (disposed || (ticket && !isCurrent(ticket))) return false;
    sync(); const previousIdentity = accountIdentityKey(repository.active());
    const saved = repository.save(value);
    if (saved) {
      const nextIdentity = accountIdentityKey(repository.active());
      // Explicit repository replacement is a new selected-account lifetime even
      // when fixture/opaque credentials happen to be identical. Guarded profile
      // backfill is metadata enrichment and intentionally preserves its epoch.
      sync(!metadataOnly && !!previousIdentity && !!nextIdentity && previousIdentity !== nextIdentity);
    }
    return saved;
  }
  function selectAccount(id: unknown) {
    if (disposed) return false;
    sync(); const key = String(id || '').trim().toLowerCase(), rows = repository.accounts();
    const target = rows.find(account => accountIdentityKey(account) === key);
    if (!target) return false;
    const previous = repository.raw()?.access_token;
    const saved = repository.save(rows.map(account => ({ ...account, active: account === target })));
    if (saved) sync(previous !== target.access_token && accessTokenSubject(previous) === accessTokenSubject(target.access_token));
    return saved;
  }
  function removeAccount(id: unknown, ticket?: SessionCapture) {
    if (disposed || (ticket && !isCurrent(ticket))) return false;
    sync(); const key = String(id || '').trim().toLowerCase();
    const rows = repository.accounts().filter(account => key ? accountIdentityKey(account) !== key && account.email.trim().toLowerCase() !== key : !account.active);
    if (rows.length && !rows.some(account => account.active)) {
      rows.sort((a, b) => b.added_at - a.added_at); rows[0]!.active = true;
    }
    return saveAccounts(rows, ticket);
  }
  function backfillAccount(profile: Record<string, unknown>, ticket: SessionCapture) {
    if (!isCurrent(ticket)) return false;
    const auth = repository.raw(); if (!auth) return false;
    const rows = repository.accounts();
    const active = rows.find(account => account.active && account.access_token === auth.access_token);
    const next: AccountSession = { ...(active || { ...auth, user_id: null, email: '', display_name: '', avatar_url: null, added_at: now(), active: true }),
      ...(typeof profile.id === 'string' ? { user_id: profile.id } : {}),
      ...(typeof profile.email === 'string' ? { email: profile.email } : {}),
      ...(typeof profile.display_name === 'string' ? { display_name: profile.display_name } : {}),
      ...(typeof profile.avatar_url === 'string' || profile.avatar_url === null ? { avatar_url: profile.avatar_url } : {}),
    };
    const email = next.email.trim().toLowerCase();
    const retained = rows.filter(account => account !== active && !(next.user_id && account.user_id === next.user_id) && !(email && account.email.trim().toLowerCase() === email)).map(account => ({ ...account, active: false }));
    return saveAccounts([...retained, next], ticket, true);
  }
  async function scopedFetch(ticket: SessionCapture, url: string, init: RequestInit = {}) {
    assertCurrent(ticket);
    // Native signal composition retains cancellation through response-body
    // streaming after fetch resolves headers, without per-request listeners
    // accumulating for the rest of a long-lived tab session.
    const signal = init.signal ? AbortSignal.any([lifetime.signal, init.signal]) : lifetime.signal;
    try { const response = await host.fetch(url, { ...init, signal }); assertCurrent(ticket); return response; }
    catch (error) { assertCurrent(ticket); throw error; }
  }
  function refresh(): Promise<string | null> {
    const ticket = capture(), previous = raw();
    if (!previous?.access_token || disposed) return Promise.resolve(null);
    const key = previous.access_token, existing = refreshes.get(key); if (existing) return existing;
    const operation: Promise<string | null> = Promise.resolve().then(async () => {
      try {
        if (!isCurrent(ticket) || raw()?.access_token !== key) return null;
        const response = await scopedFetch(ticket, `${host.apiBase}/v1/auth/refresh`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
        if (!response.ok) return null;
        const token: unknown = await response.json();
        if (!isCurrent(ticket) || raw()?.access_token !== key || !token || typeof token !== 'object' || !('access_token' in token) || typeof token.access_token !== 'string') return null;
        const subject = accessTokenSubject(key);
        if (!subject || accessTokenSubject(token.access_token) !== subject) return null;
        const expiresIn = 'expires_in' in token ? Number(token.expires_in) : 0;
        if (!Number.isFinite(expiresIn) || expiresIn <= 0) return null;
        const auth = { access_token: token.access_token, expires_at: now() + Math.max(0, expiresIn * 1000 - 30_000) };
        if (!repository.rotate(key, auth)) return null;
        sync(); return auth.access_token;
      } catch { return null; }
      finally { if (refreshes.get(key) === operation) refreshes.delete(key); }
    });
    refreshes.set(key, operation); return operation;
  }
  async function ensure() {
    const ticket = capture(), auth = usable(); if (auth) return auth;
    const expired = raw(); if (!expired) return null;
    const fresh = await refresh(); assertCurrent(ticket);
    if (fresh) { const recovered = usable(); if (recovered?.access_token !== fresh) throw new Error('session changed'); return recovered; }
    if (raw()?.access_token !== expired.access_token) throw new Error('session changed');
    clear(ticket); host.redirect('expired'); return null;
  }
  async function request(path: string, init: RequestInit = {}, { handlePlanLimit = true }: RequestPolicy = {}) {
    const ticket = capture(), auth = await ensure();
    if (!auth) { if (isCurrent(ticket)) host.redirect(); throw new Error('not authenticated'); }
    assertCurrent(ticket);
    const currentAuth = () => { assertCurrent(ticket); const next = raw(); if (!next) throw new Error('session changed'); return next; };
    let requestToken = currentAuth().access_token;
    const url = path.startsWith('http') ? path : `${host.apiBase}${path}`;
    const headers = (token: string) => {
      const next = new Headers(init.headers || {}); next.set('Authorization', `Bearer ${token}`);
      const multipart = typeof FormData !== 'undefined' && init.body instanceof FormData;
      if (init.body && !multipart && !next.has('Content-Type')) next.set('Content-Type', 'application/json');
      return next;
    };
    const credentialRejected = async (response: Response) => {
      const method = String(init.method || 'GET').toUpperCase();
      const password = (method === 'POST' && ['/v1/me/password', '/v1/me/email-change', '/v1/auth/2fa/setup'].includes(path)) || (method === 'DELETE' && path === '/v1/auth/2fa');
      const code = method === 'POST' && path === '/v1/auth/2fa/confirm';
      if (!password && !code) return false;
      const detail = await response.clone().json().catch(() => null) as { code?: unknown } | null;
      assertCurrent(ticket);
      return (password && detail?.code === 'invalid_credentials') || (code && detail?.code === 'totp_invalid');
    };
    let response = await scopedFetch(ticket, url, { ...init, headers: headers(requestToken) });
    if (response.status === 401) {
      if (await credentialRejected(response)) return response;
      const next = currentAuth();
      const fresh = next.access_token !== requestToken ? next.access_token : await refresh();
      assertCurrent(ticket);
      if (fresh) {
        if (raw()?.access_token !== fresh) throw new Error('session changed');
        requestToken = fresh;
        response = await scopedFetch(ticket, url, { ...init, headers: headers(fresh) });
      }
      if (response.status === 401) {
        if (await credentialRejected(response)) return response;
        if (currentAuth().access_token !== requestToken) throw new Error('session changed');
        clear(ticket); host.redirect('expired'); throw new Error('session expired');
      }
    }
    if (response.status === 402 && handlePlanLimit) {
      let message = 'Upgrade your plan to continue';
      try { const body = await response.clone().json() as { message?: unknown } | null; if (typeof body?.message === 'string' && body.message) message = body.message; } catch { /* Malformed policy body retains the default. */ }
      assertCurrent(ticket); host.planLimit(message);
    }
    assertCurrent(ticket); return response;
  }
  async function migrateSingleAccount() {
    const ticket = capture(), auth = raw(); if (!auth || repository.accounts().length) return false;
    let profile: Record<string, unknown> = {};
    try {
      const response = await scopedFetch(ticket, `${host.apiBase}/v1/me`, { headers: { Authorization: `Bearer ${auth.access_token}` } });
      if (response.ok) { const value: unknown = await response.json(); if (value && typeof value === 'object' && !Array.isArray(value)) profile = value as Record<string, unknown>; }
    } catch { /* The account shell can still be seeded for a current offline session. */ }
    if (!isCurrent(ticket) || raw()?.access_token !== auth.access_token || repository.accounts().length) return false;
    return backfillAccount(profile, ticket);
  }
  function ensureJobAssets(): Promise<boolean> {
    const ticket = capture(); if (disposed || !current.authenticated) return Promise.reject(new Error('not authenticated'));
    if (assetOperation) return assetOperation;
    const operation = Promise.resolve().then(async () => {
      assertCurrent(ticket);
      const response = await request('/v1/auth/job-assets/session', { method: 'POST' });
      assertCurrent(ticket); if (!response.ok) throw new Error(`job asset session ${response.status}`);
      if (assetTimer !== null) cancel(assetTimer);
      assetTimer = schedule(() => {
        assetTimer = null; if (!isCurrent(ticket)) return;
        void ensureJobAssets().catch(error => { if (isCurrent(ticket)) host.warn?.('files_app: job asset session refresh failed', error); });
      }, 5 * 60 * 1000);
      return true;
    }).finally(() => { if (assetOperation === operation) assetOperation = null; });
    assetOperation = operation; return operation;
  }
  sync();
  return Object.freeze({ snapshot, capture, isCurrent, raw, usable, clear, saveAccounts, selectAccount, removeAccount, backfillAccount,
    accounts: () => { sync(); return repository.accounts(); }, activeAccount: () => { sync(); return repository.active(); },
    refresh, ensure, request, migrateSingleAccount, ensureJobAssets,
    subscribe(listener: (value: SessionSnapshot) => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    dispose() { if (disposed) return; disposed = true; epoch++; retireLifetime(); publish({ epoch, identity: '', authenticated: false, account: null }); listeners.clear(); },
  });
}
export type FilesSession = ReturnType<typeof createFilesSession>;
