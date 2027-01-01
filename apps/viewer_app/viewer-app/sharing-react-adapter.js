const required = ['connectSharing', 'openSharing', 'openSharingEmbed', 'openSharingMove', 'closeSharing', 'publishSharing', 'isSharingOpen', 'refreshSharingRequests', 'getSharingPendingRequestCount'];
const text = value => String(value ?? '');
const same = (a, b) => a?.scopeKey === b?.scopeKey && a?.pageId === b?.pageId && a?.permissionKey === b?.permissionKey && a?.prototype === b?.prototype && a?.documentId === b?.documentId && a?.workspaceId === b?.workspaceId;
const canMove = role => ['owner', 'admin', 'editor'].includes(text(role).toLowerCase());
const token = value => Object.freeze({ id: text(value.id), role: value.role === 'editor' ? 'editor' : 'viewer', revoked: value.revoked === true });
/** Authenticated transport, location and comment operations remain explicit
 * native ports. Raw token secrets never cross into React presentation state. */
export function createSharingReactAdapter({ getContext, getSnapshot, apiFetch, beforeOpen, commitLocation, deleteComment, copyText, requestsChanged, markCommentPromptSeen, hint, focusTrigger, editorUi = globalThis.window?.FigmigEditorUI }) {
  if (!editorUi || required.some(name => typeof editorUi[name] !== 'function')) throw new Error('Editor interface could not load. Refresh the page.');
  let scope = null, projects = null;
  function context() {
    const source = getContext(), next = Object.freeze({ scopeKey: text(source.scopeKey), pageId: text(source.pageId), permissionKey: text(source.permissionKey), available: source.available === true, prototype: source.prototype === true, documentId: text(source.documentId), workspaceId: text(source.workspaceId), projectId: text(source.projectId), canInvite: source.canInvite === true, canReview: source.canReview === true, canManagePublic: source.canManagePublic === true });
    if (!same(scope, next)) { scope = next; projects = null; } return next;
  }
  function snapshot() {
    const source = getSnapshot(), identity = source.identity || {}, links = source.links || {};
    return Object.freeze({ fileName: text(source.fileName), role: text(source.role), identity: Object.freeze({ name: text(identity.name), avatar: text(identity.avatar), userId: text(identity.userId), prototypeName: text(identity.prototypeName || identity.name) }), links: Object.freeze({ main: text(links.main), dev: text(links.dev), prototype: text(links.prototype), embed: text(links.embed) }) });
  }
  function assertCurrent(op, permission) {
    const live = context();
    if (op.signal.aborted || !op.isCurrent() || !live.available || !same(op.context, live) || permission && !live[permission]) throw new DOMException('The editor context changed.', 'AbortError');
  }
  const path = op => { if (!op.context.documentId) throw new Error('Sharing is only available for saved documents.'); return `/v1/documents/${encodeURIComponent(op.context.documentId)}`; };
  async function request(url, init, op, permission) { assertCurrent(op, permission); const response = await apiFetch(url, { ...init, signal: op.signal }); assertCurrent(op, permission); return response; }
  async function json(response, op, permission) { const value = await response.json(); assertCurrent(op, permission); return value; }
  async function publicState(op) {
    if (!op.context.documentId) return { enabled: false, tokens: [] };
    const flagResponse = await request('/v1/me/feature-flags', {}, op);
    if (!flagResponse.ok) return { enabled: false, tokens: [] };
    const flags = await json(flagResponse, op), enabled = flags?.flags?.public_share === true;
    if (!enabled || !context().canManagePublic) return { enabled, tokens: [] };
    const response = await request(`${path(op)}/share-tokens`, {}, op, 'canManagePublic');
    if (!response.ok) throw new Error('Public access could not be loaded.');
    const payload = await json(response, op, 'canManagePublic');
    return { enabled, tokens: (Array.isArray(payload.tokens) ? payload.tokens : []).map(token) };
  }
  editorUi.connectSharing({
    context, snapshot, beforeOpen,
    async loadMembers(op) {
      const response = await request(`${path(op)}/share`, {}, op, 'canReview');
      if (!response.ok) throw new Error('Shared access could not be loaded.');
      const payload = await json(response, op, 'canReview');
      return (Array.isArray(payload.shares) ? payload.shares : []).map(row => Object.freeze({ id: text(row.principal_id), name: text(row.display_name), email: text(row.email), role: text(row.role) }));
    },
    async loadRequests(op) {
      const response = await request(`${path(op)}/edit-requests`, {}, op, 'canReview');
      if (!response.ok) throw new Error('Edit requests could not be loaded.');
      const payload = await json(response, op, 'canReview');
      return (Array.isArray(payload.requests) ? payload.requests : []).map(row => Object.freeze({ id: text(row.id), name: text(row.requester_display_name), email: text(row.requester_email), avatar: text(row.requester_avatar_url), status: text(row.status) }));
    },
    loadPublic: publicState,
    async invite(email, op) {
      const value = text(email).trim(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw new Error("That doesn't look like a valid email");
      const resolved = await request('/v1/users/resolve', { method: 'POST', body: JSON.stringify({ email: value }) }, op, 'canInvite');
      if (resolved.status === 404) throw new Error('No Figmig account with that email');
      if (!resolved.ok) throw new Error('Invite failed');
      const user = await json(resolved, op, 'canInvite'); if (!user?.id) throw new Error('Invite failed');
      const response = await request(`${path(op)}/share`, { method: 'POST', body: JSON.stringify({ principal_type: 'user', principal_id: user.id, role: 'editor' }) }, op, 'canInvite');
      if (response.status === 403) throw new Error('Only the owner can share this document');
      if (!response.ok) throw new Error('Invite failed');
      return text(user.display_name || value);
    },
    async updateMember(id, role, op) {
      if (!id || role !== null && !['viewer', 'editor'].includes(role)) throw new Error('Invalid sharing role');
      const response = await request(role === null ? `${path(op)}/share/${encodeURIComponent(id)}` : `${path(op)}/share`, role === null ? { method: 'DELETE' } : { method: 'POST', body: JSON.stringify({ principal_type: 'user', principal_id: id, role }) }, op, 'canInvite');
      if (!response.ok && !(role === null && response.status === 404)) throw new Error(role === null ? 'Remove failed' : 'Role change failed');
    },
    async decideRequest(id, action, op) {
      if (!id || !['approve', 'deny'].includes(action)) throw new Error('Invalid edit request');
      const response = await request(`${path(op)}/edit-requests/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ action }) }, op, 'canReview');
      if (!response.ok && response.status !== 409) throw new Error('Could not update the edit request');
    },
    async savePublic(audience, role, _publishedTokens, op) {
      assertCurrent(op, 'canManagePublic');
      if (!['anyone', 'invited'].includes(audience) || !['viewer', 'editor'].includes(role)) throw new Error('Invalid sharing settings');
      // Re-read canonical tokens before a multi-request mutation. The UI's
      // detached list cannot authorize revoking an arbitrary native resource.
      const current = await publicState(op); assertCurrent(op, 'canManagePublic');
      if (!current.enabled) throw new Error('Public links are unavailable.');
      const active = current.tokens.filter(row => !row.revoked);
      for (const row of active.filter(row => audience === 'invited' || row.role !== role)) {
        const response = await request(`${path(op)}/share-tokens/${encodeURIComponent(row.id)}`, { method: 'DELETE' }, op, 'canManagePublic');
        if (!response.ok && response.status !== 404) throw new Error('Could not update sharing settings');
      }
      if (audience === 'anyone' && !active.some(row => row.role === role)) {
        // The reachable settings UI cannot mint an editor token. Existing
        // editor tokens may remain selected; their server role is preserved.
        if (role !== 'viewer') throw new Error('Public editing is unavailable.');
        const response = await request(`${path(op)}/share-tokens`, { method: 'POST', body: JSON.stringify({ role }) }, op, 'canManagePublic');
        if (!response.ok) throw new Error('Could not update sharing settings');
        // This dialog only manages access. Files owns public-link copying.
        // Never cache the one-time bearer in the editor or its React store.
      }
    },
    async loadProjects(op) {
      const base = `/v1/workspaces/${encodeURIComponent(op.context.workspaceId)}`;
      const workspaceResponse = await request(base, { cache: 'no-store' }, op);
      if (!workspaceResponse.ok) throw new Error('Projects could not be loaded. Try again.');
      const workspace = await json(workspaceResponse, op), role = text(workspace.your_role).toLowerCase();
      if (!canMove(role)) { projects = { scope: op.context, role, rows: [] }; return { role, projects: [] }; }
      const response = await request(`${base}/projects`, { cache: 'no-store' }, op);
      if (!response.ok) throw new Error('Projects could not be loaded. Try again.');
      const payload = await json(response, op), rows = (Array.isArray(payload.projects) ? payload.projects : []).filter(row => !row.archived).map(row => Object.freeze({ id: text(row.id), name: text(row.name || 'Untitled project'), parent: text(row.parent_name || row.team_name || row.workspace_name || 'Projects'), starred: row.starred === true, drafts: false }));
      if (op.context.projectId) rows.unshift(Object.freeze({ id: '__drafts__', name: 'Drafts', parent: 'Projects', starred: false, drafts: true }));
      projects = { scope: op.context, role, rows }; return { role, projects: rows };
    },
    async move(project, op) {
      assertCurrent(op); const canonical = projects && same(projects.scope, op.context) && canMove(projects.role) && projects.rows.find(row => row.id === project.id);
      if (!canonical || canonical.id === context().projectId) throw new Error('Choose an available destination project.');
      const projectId = canonical.drafts ? null : canonical.id;
      const response = await request(path(op), { method: 'PATCH', body: JSON.stringify({ project_id: projectId }) }, op);
      if (response.status === 403) throw new Error('You need can edit access in the destination project.');
      if (!response.ok) throw new Error('The file could not be moved. Try again.');
      const moved = await json(response, op); assertCurrent(op);
      commitLocation({ documentId: op.context.documentId, workspaceId: text(moved?.workspace_id || op.context.workspaceId), projectId: Object.hasOwn(moved || {}, 'project_id') ? moved.project_id || null : projectId }, op);
    },
    async deleteComment(id, op) { assertCurrent(op); await deleteComment(id, op); assertCurrent(op); },
    async copy(value, op) {
      assertCurrent(op);
      // The native clipboard controller may fall back after an async rejection.
      // Revalidate the captured document as well as the modal operation before
      // it creates/selects a textarea or issues a legacy clipboard write.
      const copied = await copyText(value, { ...op, isCurrent: () => {
        try { assertCurrent(op); return true; } catch { return false; }
      } });
      assertCurrent(op); return copied === true;
    },
    requestsChanged, markCommentPromptSeen, hint, focusTrigger,
  });
  return Object.freeze({ openShareModal: options => editorUi.openSharing(options), openShareEmbedCodeModal: () => editorUi.openSharingEmbed(), openShareMoveModal: () => editorUi.openSharingMove(), closeShareModal: options => editorUi.closeSharing(options), renderShareModal: () => editorUi.publishSharing(), isShareModalOpen: () => editorUi.isSharingOpen(), loadDocumentEditRequests: () => editorUi.refreshSharingRequests(), pendingRequestCount: () => editorUi.getSharingPendingRequestCount() });
}
