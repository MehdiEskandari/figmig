// Bounded synthetic accounts only. This fixture never contacts the real API/providers.
export const handoffUsers = {
  a: { id: 'handoff-a', email: 'a@handoff.example.test', display_name: 'Handoff account A' },
  b: { id: 'handoff-b', email: 'b@handoff.example.test', display_name: 'Handoff account B' },
};
export const handoffWorkspaces = {
  a: 'handoff-workspace-a', b: 'handoff-workspace-b', shared: 'handoff-workspace-shared',
};
export const handoffInvite = `fmwi_${'I'.repeat(43)}`;
export const handoffVerification = `fmve_${'V'.repeat(43)}`;
export const handoffJwt = (key, nonce = 'active') => `e30.${Buffer.from(JSON.stringify({ sub: handoffUsers[key].id, nonce })).toString('base64url')}.fixture`;
const jwtIdentity = token => {
  try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).sub; } catch { return ''; }
};
const cookie = key => `handoff_fixture_session=${key}; Path=/; HttpOnly; SameSite=Lax`;
export function createAuthFilesHandoffFixture() {
  const state = { requests: [], denied: new Set(), alreadyMember: false, providerAccount: 'a', providerFailure: false, refreshAccount: null,
    preferences: { a: { workspaceId: handoffWorkspaces.a, pageRoute: 'drafts' }, b: { workspaceId: handoffWorkspaces.b, pageRoute: 'drafts' } } };
  const profile = key => ({ ...handoffUsers[key], avatar_url: null, theme: 'light', language: 'en', settings: {}, linked_oauth_providers: [] });
  function response(url, { method, body, headers }) {
    const path = url.pathname, access = (headers.authorization || '').replace(/^Bearer /, '');
    const subject = jwtIdentity(access), key = Object.keys(handoffUsers).find(key => handoffUsers[key].id === subject);
    const request = { path, query: url.search, method, body, account: key || '', authorization: headers.authorization || '' };
    state.requests.push(request);
    if (method === 'POST' && path === '/v1/auth/password') {
      const login = Object.keys(handoffUsers).find(key => handoffUsers[key].email === body?.email);
      if (!login || body?.password !== 'HandoffPassword123!') return { status: 401, data: { message: 'Invalid fixture credentials' } };
      return { data: { access_token: handoffJwt(login), expires_in: 3600 }, headers: { 'Set-Cookie': cookie(login) } };
    }
    if (method === 'GET' && /^\/v1\/auth\/oauth\/(google|github)\/start$/.test(path)) {
      if (state.providerFailure) return { status: 503, html: '<h1>Fixture provider unavailable</h1>' };
      return { status: 302, headers: { Location: `/files/#auth=oauth&access_token=${encodeURIComponent(handoffJwt(state.providerAccount))}&expires_in=3600`, 'Set-Cookie': cookie(state.providerAccount) } };
    }
    if (method === 'POST' && path === '/v1/auth/refresh') {
      const cookieKey = /(?:^|;\s*)handoff_fixture_session=([ab])(?:;|$)/.exec(headers.cookie || '')?.[1];
      const refreshed = state.refreshAccount || cookieKey;
      return refreshed ? { data: { access_token: handoffJwt(refreshed, 'refreshed'), expires_in: 3600 } } : { status: 401, data: {} };
    }
    if (method === 'POST' && path === '/v1/invites/inspect') {
      if (body?.token !== handoffInvite) return { status: 404, data: {} };
      return { data: { workspace_id: handoffWorkspaces.shared, workspace_name: 'Shared handoff workspace', role: 'editor', invited_by_display_name: 'Fixture inviter', kind: 'email', recipient_hint: 'b***@handoff.example.test' } };
    }
    if (!key || access === handoffJwt(key, 'expired')) return { status: 401, data: { message: 'Expired fixture session' } };
    if (method === 'DELETE' && path === '/v1/auth/session') return { data: {}, headers: { 'Set-Cookie': 'handoff_fixture_session=; Path=/; HttpOnly; Max-Age=0; SameSite=Lax' } };
    if (method === 'POST' && path === '/v1/invites/accept') {
      if (body?.token !== handoffInvite) return { status: 404, data: {} };
      if (state.denied.has(key)) return { status: 403, data: {} };
      return { status: state.alreadyMember ? 409 : 200, data: { workspace_id: handoffWorkspaces.shared, workspace_name: 'Shared handoff workspace' } };
    }
    if (method === 'POST' && path === '/v1/auth/email-verification/confirm') return { status: body?.token === handoffVerification ? 200 : 400, data: {} };
    if (method === 'POST' && path === '/v1/auth/email-verification/request') return { data: {} };
    if (path === '/v1/me/ui-preferences') {
      if (method === 'GET') return { data: { prefs: { ...state.preferences[key] } } };
      if (method === 'PATCH' && body?.prefs && typeof body.prefs === 'object') { Object.assign(state.preferences[key], body.prefs); return { status: 204 }; }
    }
    if (method === 'POST' && path === '/v1/auth/job-assets/session') return { data: {} };
    if (method === 'POST' && path === '/v1/realtime/user-events-ticket') return { data: { ticket: 'handoff-fixture-ticket' } };
    if (method !== 'GET') throw new Error(`Unexpected fixture mutation ${method} ${path}`);
    if (path === '/v1/me') return { data: profile(key) };
    if (path === '/v1/me/stats') return { data: { document_count: 2 } };
    if (path === '/v1/me/feature-flags') return { data: { flags: { public_share: false } } };
    if (path === '/v1/me/stars') return { data: { document_ids: [] } };
    if (path === '/v1/me/project-stars') return { data: { project_ids: [] } };
    const allowed = [handoffWorkspaces[key], handoffWorkspaces.shared];
    if (path === '/v1/workspaces') return { data: { workspaces: allowed.map((id, index) => ({ id, name: index ? 'Shared handoff workspace' : `Account ${key.toUpperCase()} workspace`, your_role: 'owner', plan: 'starter' })) } };
    if (path === '/v1/documents') {
      const selected = url.searchParams.get('workspace');
      if (selected && !allowed.includes(selected)) throw new Error(`Unlisted workspace request ${selected}`);
      const documents = allowed.filter(id => !selected || selected === id).map((id, index) => ({ id: `${handoffUsers[key].id}-${id === handoffWorkspaces.shared ? 'shared' : 'own'}-doc`, workspace_id: id, name: `Account ${key.toUpperCase()} ${id === handoffWorkspaces.shared ? 'shared' : 'own'} design`, your_role: 'owner', project_id: null, tags: [], created_at: '2026-09-24T00:00:00Z', updated_at: '2026-09-24T00:00:00Z', last_viewed_at: '2026-09-24T00:00:00Z' }));
      return { data: { documents, next_offset: null } };
    }
    const resource = /^\/v1\/workspaces\/([^/]+)\/(projects|tags)$/.exec(path);
    if (resource) {
      if (!allowed.includes(decodeURIComponent(resource[1]))) throw new Error(`Unlisted workspace resource ${path}`);
      return { data: resource[2] === 'projects' ? { projects: [] } : { tags: [] } };
    }
    if (path === '/v1/organizations') return { data: { organizations: [] } };
    if (path === '/v1/notifications') return { data: { notifications: [], next_cursor: null } };
    if (path === '/v1/notifications/unread-count') return { data: { count: 0 } };
    throw new Error(`Unexpected fixture request ${method} ${path}`);
  }
  return { state, response };
}
