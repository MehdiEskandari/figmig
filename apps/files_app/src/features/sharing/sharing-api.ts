import type { InviteLink, InviteRole, ProjectMember, SharingApi, SharingModel } from './types';

// Secrets only come from a server-provided fragment URL. Never synthesize a
// token route/query or recover a one-time secret from a list row/token prefix.
export function safeInviteUrl(value: unknown, origin: string) {
  if (typeof value !== 'string' || !value) return '';
  try {
    const url = new URL(value, origin);
    const fragment = new URLSearchParams(url.hash.slice(1));
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search
      || !['/files/', '/invite/'].includes(url.pathname) || [...fragment.keys()].length !== 1
      || !/^fmwi_[A-Za-z0-9_-]{32,128}$/.test(fragment.get('invite') || '')) return '';
    return url.href;
  } catch { return ''; }
}
export function parseInviteEmails(value: string): string[] {
  const emails = [...new Set(value.trim().split(/[\s,;]+/).filter(Boolean).map(email => email.toLowerCase()))];
  if (!emails.length) throw new Error('Add an email to invite.');
  if (emails.some(email => !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email))) throw new Error('Enter valid email addresses separated by commas.');
  return emails;
}
function member(value: unknown): ProjectMember {
  const row = value as Partial<ProjectMember> | null;
  if (!row || typeof row.user_id !== 'string' || typeof row.email !== 'string' || !['viewer', 'editor', 'admin'].includes(row.role || '')) throw new Error('The member response was invalid. Reload and try again.');
  return { user_id: row.user_id, email: row.email, display_name: typeof row.display_name === 'string' ? row.display_name : row.email, role: row.role! };
}
export function createSharingApi(request: (url: string, init?: RequestInit) => Promise<Response>, origin: string, linksChanged: (workspaceId: string) => void = () => {}): SharingApi {
  const workspacePath = (model: SharingModel) => `/v1/workspaces/${encodeURIComponent(model.workspaceId)}`;
  const projectPath = (model: SharingModel) => {
    if (model.kind !== 'project') throw new Error('Open a project first.');
    return `/v1/projects/${encodeURIComponent(model.projectId)}/members`;
  };
  async function checked(url: string, init?: RequestInit) {
    const response = await request(url, init);
    if (!response.ok) throw new Error(response.status === 403 ? 'You no longer have permission to manage sharing here.'
      : response.status === 404 ? 'This resource is no longer available.'
      : response.status === 409 ? 'That email already has a pending invitation.' : 'The request failed. Try again.');
    return response;
  }
  function link(value: unknown, fresh = false): InviteLink {
    const row = value as { id?: unknown; role?: unknown; enabled?: boolean; share_url?: unknown } | null;
    if (!row || typeof row.id !== 'string' || !['viewer', 'editor'].includes(String(row.role))) throw new Error('The invite link response was invalid. Reload and try again.');
    return { id: row.id, role: row.role as InviteRole, enabled: row.enabled !== false, shareUrl: fresh ? safeInviteUrl(row.share_url, origin) : '' };
  }
  return {
    async load(model) {
      if (model.kind === 'project') {
        const data = await (await checked(projectPath(model))).json();
        if (!Array.isArray(data.members)) throw new Error('Could not read project members. Try again.');
        return { members: data.members.map(member), links: [] };
      }
      if (!model.canManage) return { members: [], links: [] };
      const data = await (await checked(`${workspacePath(model)}/invite-links`)).json();
      if (!Array.isArray(data.links)) throw new Error('Could not read invite links. Try again.');
      return { members: [], links: data.links.map((row: unknown) => link(row)).filter((row: InviteLink) => row.enabled) };
    },
    async invite(model, email, role) {
      if (model.kind === 'project') {
        const response = await request(projectPath(model), { method: 'POST', body: JSON.stringify({ email, role }) });
        if (response.status === 404) throw new Error('No registered account found. Invite this person to the team first.');
        if (!response.ok) throw new Error(response.status === 403 ? 'You no longer have permission to invite project members.' : 'Could not add this member. Try again.');
        return { email, kind: 'member', message: 'Added to the project', member: member(await response.json()) };
      }
      const response = await checked(`${workspacePath(model)}/invite`, { method: 'POST', body: JSON.stringify({ email, role }) });
      const data = await response.json();
      if (data.kind === 'pending') {
        const url = safeInviteUrl(data.accept_url, origin);
        return { email, kind: 'pending', message: url ? 'Invite created. Copy the link to share it.' : 'Invite created. A shareable link was not returned.', url };
      }
      if (data.kind !== 'member') throw new Error('Could not read the invite result. Check team membership before retrying.');
      return { email, kind: 'member', message: 'Added to the team' };
    },
    async createLink(model, role) {
      const response = await checked(`${workspacePath(model)}/invite-links`, { method: 'POST', body: JSON.stringify({ role }) });
      linksChanged(model.workspaceId);
      const result = link(await response.json(), true);
      if (result.role !== role) throw new Error('The invite link role did not match. Reload and try again.');
      return result;
    },
    async disableLinks(model) {
      await checked(`${workspacePath(model)}/invite-links`, { method: 'PATCH', body: JSON.stringify({ enabled: false }) });
      linksChanged(model.workspaceId);
    },
    async changeMember(model, id, role) {
      await checked(`${projectPath(model)}/${encodeURIComponent(id)}`, { method: role === null ? 'DELETE' : 'PATCH', ...(role === null ? {} : { body: JSON.stringify({ role }) }) });
    },
  };
}
