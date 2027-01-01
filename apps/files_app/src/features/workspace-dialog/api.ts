import { responseObject as object, responseString as string } from '../admin/response';
import type { SeatRole } from '../seat-dialogs/types';
import { parseSeatMember, seatRoles } from '../seat-dialogs/api';
import { safeInviteUrl, parseInviteEmails } from '../sharing/sharing-api';
import type { InvitationResult, PendingInvitation, WorkspaceDialogHost, WorkspaceRole } from './types';
type Request = WorkspaceDialogHost['request'];
const base = (id: string) => `/v1/workspaces/${encodeURIComponent(id)}`;
export class WorkspaceDialogAccessError extends Error {}
async function checked(response: Response, fallback: string) {
  if (response.status === 403) throw new WorkspaceDialogAccessError('You no longer have permission to make this change.');
  if (!response.ok) {
    let message = ''; try { const row = object(await response.json()); message = typeof row.message === 'string' ? row.message : ''; } catch { /* preserve fallback */ }
    throw new Error(response.status === 409 ? message || 'That email already has a pending invitation.' : message || `${fallback} (${response.status})`);
  }
  return response;
}
function invitation(value: unknown, workspaceId: string): PendingInvitation {
  const row = object(value), id = string(row.id), email = string(row.email), expiresAt = string(row.expires_at);
  if (!id || row.workspace_id !== workspaceId || !email || ![...seatRoles, 'owner'].includes(String(row.role)) || !Number.isFinite(Date.parse(expiresAt))) throw new Error('Invalid pending invitation');
  // Listing never retains token prefixes, raw tokens or one-time URLs.
  return { id, email, role: row.role as PendingInvitation['role'], expiresAt };
}
export async function fetchPendingInvitations(request: Request, id: string, signal: AbortSignal) {
  const body = object(await (await checked(await request(`${base(id)}/invites`, { method: 'GET', signal }), 'Could not load invitations')).json());
  if (!Array.isArray(body.invites)) throw new Error('Invalid invitations response');
  const rows = body.invites.map(row => invitation(row, id));
  if (new Set(rows.map(row => row.id)).size !== rows.length) throw new Error('Duplicate invitation identity');
  return rows;
}
export async function cancelPendingInvitation(request: Request, id: string, inviteId: string, signal: AbortSignal) {
  const response = await request(`${base(id)}/invites/${encodeURIComponent(inviteId)}`, { method: 'DELETE', signal });
  if (response.status !== 404) await checked(response, 'Could not cancel invitation');
}
export async function inviteWorkspaceMember(request: Request, id: string, email: string, role: SeatRole, origin: string, signal: AbortSignal): Promise<InvitationResult> {
  const emails = parseInviteEmails(email);
  if (emails.length !== 1) throw new Error('Enter one email address.');
  if (!seatRoles.includes(role)) throw new Error('Invalid invitation role');
  const body = object(await (await checked(await request(`${base(id)}/invite`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: emails[0], role }) }), 'Could not invite member')).json());
  if (body.kind === 'member') {
    const member = parseSeatMember(body, id);
    if (member.role !== role || member.email.toLowerCase() !== emails[0]) throw new Error('Invitation could not be confirmed. Reload members.');
    return { kind: 'member', member };
  }
  if (body.kind !== 'pending') throw new Error('Invitation could not be confirmed. Reload invitations.');
  const row = invitation(body, id);
  if (row.role !== role || row.email.toLowerCase() !== emails[0]) throw new Error('Invitation could not be confirmed. Reload invitations.');
  return { kind: 'pending', invitation: row, url: safeInviteUrl(body.accept_url, origin) };
}
export async function changeWorkspaceMemberRole(request: Request, id: string, userId: string, role: WorkspaceRole, signal: AbortSignal) {
  if (![...seatRoles, 'owner'].includes(role)) throw new Error('Invalid member role');
  const body = await (await checked(await request(`${base(id)}/members/${encodeURIComponent(userId)}`, { method: 'PATCH', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role }) }), 'Could not change member role')).json();
  const member = parseSeatMember(body, id);
  if (member.user_id !== userId || member.role !== role) throw new Error('Role change could not be confirmed. Reload members.');
  return member;
}
