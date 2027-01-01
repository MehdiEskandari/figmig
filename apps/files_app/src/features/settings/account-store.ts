import { createStore } from 'zustand/vanilla';
import type { SettingsFormResult } from './form-types';

export interface AccountProfile { name: string; email: string; avatar: string; user_id: string; role: string; language: string }
export interface SessionRow { id: string; user_agent: string; last_seen_ip: string; created_at: string; is_current: boolean }
export interface TokenRow { id: string; name: string; token_prefix: string; created_at: string; expires_at: string | null; last_used_at: string | null }
export interface AppRow { authorization_id: string; app_name: string; app_logo_url: string; app_homepage_url: string; scopes: string[]; last_used_at: string | null }
type Resource = 'community' | 'totp' | 'sessions' | 'tokens' | 'apps';
type ListResource = 'sessions' | 'tokens' | 'apps';
type Row = SessionRow | TokenRow | AppRow;
export interface SettingsAccountHost {
  identity(): string;
  request(url: string, init?: RequestInit): Promise<Response>;
  notify(message: string): void;
  changed(): void;
  profileChanged(profile: AccountProfile): void;
  confirm(message: string, options?: Record<string, unknown>): Promise<boolean>;
  prompt(message: string, initial: string, options?: Record<string, unknown>): Promise<string | null>;
  deleted(): void;
}
const blankProfile = (): AccountProfile => ({ name: 'You', email: '', avatar: '', user_id: '', role: '', language: 'en' });
const blankResources = () => ({
  community: { profile: null as null | { handle: string; display_name: string; avatar_url: string | null }, loaded: false, loading: false, error: '' },
  totp: { enabled: false, enabledAt: null as string | null, setupSecret: '', setupUri: '', setupQr: '', busy: false, error: '' },
  security: { sessions: [] as SessionRow[], sessionsLoading: false, sessionsLoaded: false, sessionsError: '',
    tokens: [] as TokenRow[], tokensLoading: false, tokensLoaded: false, tokensError: '',
    connectedApps: [] as AppRow[], connectedAppsLoading: false, connectedAppsLoaded: false, connectedAppsError: '', lastMintedSecret: '' },
  currentSessionId: null as string | null,
});
const endpoints: Record<Resource, string> = { community: '/v1/me/community-profile', totp: '/v1/auth/2fa', sessions: '/v1/auth/sessions', tokens: '/v1/auth/tokens', apps: '/v1/me/connected-apps' };
function record(value: unknown): Record<string, unknown> { if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid account response'); return value as Record<string, unknown>; }
function str(value: unknown) { return typeof value === 'string' ? value : ''; }
function optional(value: unknown) { return typeof value === 'string' ? value : null; }
function id(value: unknown) { if (typeof value !== 'string' || !value.trim()) throw new Error('Invalid account resource'); return value; }
function rows(value: unknown, kind: ListResource): Row[] {
  const body = record(value), input = body[kind === 'apps' ? 'connected' : kind];
  if (!Array.isArray(input)) throw new Error('Invalid account resource list');
  const seen = new Set<string>();
  return input.map(raw => {
    const r = record(raw), key = id(r[kind === 'apps' ? 'authorization_id' : 'id']);
    if (seen.has(key)) throw new Error('Duplicate account resource'); seen.add(key);
    if (kind === 'sessions') return { id: key, user_agent: str(r.user_agent), last_seen_ip: str(r.last_seen_ip), created_at: str(r.created_at), is_current: r.is_current === true };
    if (kind === 'tokens') return { id: key, name: str(r.name), token_prefix: str(r.token_prefix), created_at: str(r.created_at), expires_at: optional(r.expires_at), last_used_at: optional(r.last_used_at) };
    if (!Array.isArray(r.scopes) || r.scopes.some(s => typeof s !== 'string')) throw new Error('Invalid app permissions');
    return { authorization_id: key, app_name: str(r.app_name), app_logo_url: str(r.app_logo_url), app_homepage_url: str(r.app_homepage_url), scopes: r.scopes as string[], last_used_at: optional(r.last_used_at) };
  });
}
export const accountLanguages = [{ code: 'en', label: 'English' }, { code: 'fa', label: 'فارسی (Persian)' }, { code: 'fr', label: 'Français' }, { code: 'de', label: 'Deutsch' }, { code: 'es', label: 'Español' }, { code: 'ja', label: '日本語' }, { code: 'zh', label: '中文' }];

/** Account resources have one actor lifetime; panel close additionally retires secret operations. */
export function createSettingsAccountStore(host: SettingsAccountHost) {
  const store = createStore(() => ({ identity: '', profile: blankProfile(), ...blankResources(), pending: [] as string[] }));
  let generation = 0, panelGeneration = 0, disposed = false;
  const revisions: Record<Resource | 'profile', number> = { community: 0, totp: 0, sessions: 0, tokens: 0, apps: 0, profile: 0 };
  const reads = new Map<Resource, Promise<void>>(), controllers = new Set<AbortController>();
  const pending = new Set<string>();
  function changed() { host.changed(); }
  function sync() {
    const identity = host.identity();
    if (store.getState().identity !== identity) {
      generation++; panelGeneration++; controllers.forEach(c => c.abort()); controllers.clear(); reads.clear(); pending.clear();
      store.setState({ identity, profile: blankProfile(), ...blankResources(), pending: [] });
    }
    return identity;
  }
  function capture() { sync(); return { generation, identity: store.getState().identity, panel: panelGeneration }; }
  function current(ticket: ReturnType<typeof capture>, panel = false) { return !disposed && !!ticket.identity && ticket.generation === generation && ticket.identity === host.identity() && (!panel || ticket.panel === panelGeneration); }
  async function request(ticket: ReturnType<typeof capture>, url: string, init: RequestInit = {}, allow404 = false) {
    if (!current(ticket)) throw new Error('Account changed');
    const controller = new AbortController(); controllers.add(controller);
    try {
      const response = await host.request(url, { ...init, signal: controller.signal });
      if (!current(ticket)) throw new Error('Account changed');
      if (!response.ok && !(allow404 && response.status === 404)) {
        let message = response.status === 401 ? 'Wrong code — try again' : `Request failed (${response.status})`;
        try { const body = record(await response.json()); if (str(body.message)) message = str(body.message); } catch { /* Keep safe fallback. */ }
        throw new Error(message);
      }
      if (response.status === 204 || response.status === 404) return null;
      const result: unknown = await response.json();
      if (!current(ticket)) throw new Error('Account changed');
      return result;
    } finally { controllers.delete(controller); }
  }
  function listStatus(kind: ListResource, patch: { loading?: boolean; loaded?: boolean; error?: string }) {
    const prefix = kind === 'apps' ? 'connectedApps' : kind;
    const fields = Object.fromEntries(Object.entries(patch).map(([key, value]) => [prefix + key.charAt(0).toUpperCase() + key.slice(1), value]));
    store.setState(s => ({ security: { ...s.security, ...fields } }));
  }
  function acceptProfile(value: unknown, publish = true) {
    sync(); const row = record(value), previous = store.getState().profile;
    const profile = { name: 'display_name' in row ? str(row.display_name) || str(row.email) || 'You' : previous.name,
      email: 'email' in row ? str(row.email) : previous.email, avatar: 'avatar_url' in row ? str(row.avatar_url) : previous.avatar,
      user_id: 'id' in row ? str(row.id) : previous.user_id, role: 'role' in row ? str(row.role) : previous.role,
      language: 'language' in row ? str(row.language) || 'en' : previous.language };
    revisions.profile++; store.setState({ profile }); if (publish) host.profileChanged(profile); changed();
  }
  async function load(kind: Resource, force = false) {
    const ticket = capture(); if (!current(ticket)) return;
    if (reads.has(kind)) return reads.get(kind);
    if (kind === 'community' && store.getState().community.loaded && !force) return;
    const revision = revisions[kind];
    if (kind === 'community') store.setState(s => ({ community: { ...s.community, loading: true, error: '' } }));
    else if (kind === 'totp') store.setState(s => ({ totp: { ...s.totp, error: '' } }));
    else listStatus(kind, { loading: true, error: '' });
    changed();
    let work!: Promise<void>;
    work = (async () => {
      try {
        const data = await request(ticket, endpoints[kind]);
        if (!current(ticket) || revision !== revisions[kind]) return;
        if (kind === 'community') {
          const r = data === null ? {} : record(data); const profile = r.handle === null || !('handle' in r) ? null : { handle: id(r.handle), display_name: str(r.display_name), avatar_url: optional(r.avatar_url) };
          store.setState({ community: { profile, loaded: true, loading: false, error: '' } });
        } else if (kind === 'totp') {
          const r = record(data); if (typeof r.enabled !== 'boolean') throw new Error('Invalid security response');
          store.setState(s => ({ totp: { ...s.totp, enabled: r.enabled as boolean, enabledAt: optional(r.enabled_at) } }));
        } else {
          const list = rows(data, kind);
          const key = kind === 'apps' ? 'connectedApps' : kind;
          store.setState(s => ({ security: { ...s.security, [key]: list } }));
          if (kind === 'sessions') store.setState({ currentSessionId: (list as SessionRow[]).find(r => r.is_current)?.id || null });
          listStatus(kind, { loaded: true });
        }
      } catch (error) {
        if (!current(ticket) || revision !== revisions[kind]) return;
        const message = error instanceof Error ? error.message : 'Could not load account settings';
        if (kind === 'community') store.setState(s => ({ community: { ...s.community, error: message } }));
        else if (kind === 'totp') store.setState(s => ({ totp: { ...s.totp, error: message } }));
        else listStatus(kind, { error: message });
      } finally {
        if (current(ticket)) {
          if (kind === 'community') store.setState(s => ({ community: { ...s.community, loading: false } }));
          else if (kind !== 'totp') listStatus(kind, { loading: false });
          changed();
        }
        if (reads.get(kind) === work) reads.delete(kind);
      }
    })(); reads.set(kind, work); return work;
  }
  async function operation(key: string, run: (ticket: ReturnType<typeof capture>) => Promise<void>, panel = true) {
    const ticket = capture(); if (!current(ticket) || pending.has(key)) return;
    pending.add(key); store.setState({ pending: [...pending] }); changed();
    try { await run(ticket); } catch (error) { if (current(ticket, panel)) host.notify(error instanceof Error ? error.message : 'Could not update account'); }
    finally { if (current(ticket)) { pending.delete(key); store.setState({ pending: [...pending] }); changed(); } }
  }
  function revoke(kind: ListResource, key: string) {
    return operation(`${kind}:${key}`, async ticket => {
      if (!key || (kind === 'sessions' && key === store.getState().currentSessionId)) return;
      const items = kind === 'apps' ? store.getState().security.connectedApps : store.getState().security[kind];
      if (!items.some(row => ('id' in row ? row.id : row.authorization_id) === key)) return;
      if (kind === 'apps' && !await host.confirm("Revoke this app's access?\n\nThe app will be signed out and will need to be authorized again to access your account.", { title: 'Revoke app access?', confirmLabel: 'Revoke', tone: 'danger' })) return;
      if (!current(ticket, true)) return;
      revisions[kind]++;
      await request(ticket, `${endpoints[kind]}/${encodeURIComponent(key)}`, { method: 'DELETE' }, true);
      if (!current(ticket)) return;
      revisions[kind]++; // A GET begun during the delete must not resurrect it.
      const field = kind === 'apps' ? 'connectedApps' : kind;
      store.setState(s => ({ security: { ...s.security, [field]: (s.security[field] as Row[]).filter(row => ('id' in row ? row.id : row.authorization_id) !== key) } }));
      host.notify(kind === 'sessions' ? 'Session signed out' : kind === 'tokens' ? 'Token revoked' : 'Access revoked');
    });
  }
  function clearSecrets() {
    panelGeneration++; store.setState(s => ({ security: { ...s.security, lastMintedSecret: '' }, totp: { ...s.totp, setupSecret: '', setupUri: '', setupQr: '', busy: false } }));
  }
  function acceptForm(result: SettingsFormResult) {
    sync();
    if (result.kind === 'community') { revisions.community++; store.setState({ community: { profile: result.profile, loaded: true, loading: false, error: '' } }); host.notify(`Community profile created: @${result.profile.handle}`); }
    else if (result.kind === 'email') { acceptProfile({ email: result.email }); host.notify('Email updated'); }
    else if (result.kind === 'password') host.notify('Password updated');
    else if (result.kind === 'two-factor') {
      revisions.totp++;
      store.setState(s => ({ totp: result.action === 'disable' ? { ...s.totp, enabled: false, enabledAt: null, setupSecret: '', setupUri: '', setupQr: '' } : { ...s.totp, setupSecret: result.secret, setupUri: result.uri, setupQr: result.qr } }));
      if (result.action === 'disable') host.notify('Two-factor authentication disabled');
    } else {
      revisions.tokens++; const { secret, ...token } = result.token;
      store.setState(s => ({ security: { ...s.security, lastMintedSecret: secret, tokens: [{ ...token, last_used_at: null }, ...s.security.tokens.filter(t => t.id !== token.id)] } })); host.notify(`Token "${token.name}" created`);
    }
    changed();
  }
  async function confirmTotp(code: string) {
    await operation('confirm-totp', async ticket => {
      if (!/^\d{6}$/.test(code) || !store.getState().totp.setupSecret) return;
      revisions.totp++; store.setState(s => ({ totp: { ...s.totp, busy: true } })); changed();
      try {
        await request(ticket, '/v1/auth/2fa/confirm', { method: 'POST', body: JSON.stringify({ code }) });
        if (!current(ticket, true)) return;
        revisions.totp++; store.setState(s => ({ totp: { ...s.totp, enabled: true, enabledAt: new Date().toISOString(), setupSecret: '', setupUri: '', setupQr: '' } }));
        host.notify('Two-factor authentication enabled');
      } finally { if (current(ticket, true)) store.setState(s => ({ totp: { ...s.totp, busy: false } })); }
    }); return store.getState().totp.enabled;
  }
  function edit(field: 'name' | 'role' | 'language') {
    return operation('profile', async ticket => {
      const profile = store.getState().profile;
      const choices = accountLanguages.map((o, i) => `${i + 1}. ${o.label} (${o.code})`).join('\n');
      const message = field === 'name' ? 'Your name' : field === 'role' ? "What's your role? (e.g. Design, Research, Engineering)" : `Pick a language code:\n${choices}\n\nCode:`;
      const next = await host.prompt(message, profile[field], { title: field === 'name' ? 'Edit name' : field === 'role' ? 'Edit role' : 'Change language', inputLabel: field === 'language' ? message : field === 'name' ? 'Your name' : 'Role', confirmLabel: 'Save', ...(field === 'name' ? { validate: (value: string) => !value.trim() ? "Name can't be empty" : value.trim().length > 80 ? 'Use at most 80 characters' : '' } : {}) });
      if (next === null || !current(ticket, true)) return;
      const value = field === 'language' ? next.trim().toLowerCase() : next.trim();
      if (field === 'name' && (!value || value.length > 80)) throw new Error('Use a name between 1 and 80 characters');
      if (field === 'language' && !accountLanguages.some(o => o.code === value)) throw new Error(`Unknown language "${value}"`);
      if (profile[field] === value) return;
      revisions.profile++;
      const result = await request(ticket, '/v1/me', { method: 'PATCH', body: JSON.stringify({ [field === 'name' ? 'display_name' : field]: value }) });
      if (!current(ticket)) return;
      // Only this command's field is authoritative; unrelated fields in a full
      // /me response may predate another successful profile command.
      const row = record(result), key = field === 'name' ? 'display_name' : field;
      acceptProfile({ [key]: typeof row[key] === 'string' ? row[key] : value });
      host.notify(field === 'name' ? 'Name updated' : field === 'role' ? value ? 'Role updated' : 'Role cleared' : `Language: ${accountLanguages.find(o => o.code === value)?.label}`);
    });
  }
  function deleteAccount() {
    return operation('delete-account', async ticket => {
      const expected = store.getState().profile.email.trim(); if (!expected) throw new Error('Could not confirm account identity');
      if (!await host.confirm('Delete your account?\n\nThis hard-deletes every document you own + all sessions + tokens + notifications. This cannot be undone.')) return;
      if (!current(ticket, true)) return;
      const typed = await host.prompt(`Type your email to confirm: ${expected}`, '', { title: 'Confirm account deletion', inputLabel: `Type your email to confirm: ${expected}`, confirmLabel: 'Delete account' });
      if (typed === null || !current(ticket, true)) return;
      if (typed.trim() !== expected) throw new Error("Confirmation didn't match — aborted");
      await request(ticket, '/v1/me', { method: 'DELETE' }, true);
      if (current(ticket)) host.deleted();
    });
  }
  return { store, sync, load, revoke, edit, deleteAccount, acceptProfile, acceptForm, confirmTotp, clearSecrets,
    snapshot() { sync(); return store.getState(); },
    captureProfile() { return { ...capture(), revision: revisions.profile }; },
    hydrate(value: unknown, ticket?: { generation: number; identity: string; panel: number; revision: number }) { if (ticket && (!current(ticket) || ticket.revision !== revisions.profile)) return false; acceptProfile(value, false); return true; },
    dispose() { disposed = true; generation++; controllers.forEach(c => c.abort()); controllers.clear(); reads.clear(); pending.clear(); clearSecrets(); },
  };
}
