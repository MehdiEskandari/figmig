import { responseObject as object, responseString as string, responseRows as rows } from '../admin/response';
import { parseWorkspaceProfile } from '../workspace-settings/api';
import type { GroupRoster, MemberRole, PeopleHost, WorkspaceGroup, WorkspacePerson } from './types';
type Request = PeopleHost['request'];
export class PeopleAccessError extends Error {}
export class GroupMissingError extends Error {}
export const memberRoles: readonly MemberRole[] = ['viewer', 'editor', 'admin'];
const base = (id: string) => `/v1/workspaces/${encodeURIComponent(id)}`;
const count = (value: unknown) => { if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new Error('Invalid count'); return value; };
const date = (value: unknown) => { const result = string(value); if (!Number.isFinite(Date.parse(result))) throw new Error('Invalid activity date'); return result; };
async function checked(response: Response, message: string, missingGroup = false) {
  if (response.status === 403) throw new PeopleAccessError('Admin access required');
  if (missingGroup && response.status === 404) throw new GroupMissingError('This group is no longer available.');
  if (!response.ok) {
    let detail = ''; try { const body = object(await response.json()); detail = typeof body.message === 'string' ? body.message : ''; } catch { /* preserve fallback */ }
    throw new Error(detail || `${message} (${response.status})`);
  }
  return response;
}
function person(row: Record<string, unknown>, id: string): WorkspacePerson {
  if (row.workspace_id !== id || ![...memberRoles, 'owner'].includes(String(row.role))) throw new Error('Invalid workspace member');
  if (row.seat_type != null && !['full','view'].includes(String(row.seat_type))) throw new Error('Invalid seat type');
  if (row.billing_cycle != null && !['annual','monthly'].includes(String(row.billing_cycle))) throw new Error('Invalid billing cycle');
  const seen = row.last_seen_at ?? row.last_active_at;
  return { id: string(row.user_id), name: string(row.display_name), email: string(row.email), role: row.role as WorkspacePerson['role'], seat: row.seat_type as WorkspacePerson['seat'] ?? null, cycle: row.billing_cycle as WorkspacePerson['cycle'] ?? null, seen: seen == null ? null : date(seen) };
}
export function parseGroup(value: unknown): WorkspaceGroup {
  const row = object(value), id = string(row.id); if (!id || !string(row.name).trim()) throw new Error('Invalid group identity');
  return { id, name: string(row.name), description: row.description == null ? '' : string(row.description), count: count(row.member_count), createdAt: date(row.created_at) };
}
export async function fetchPeople(request: Request, id: string, signal: AbortSignal) {
  const result: WorkspacePerson[] = [], ids = new Set<string>(), cursors = new Set<string>(); let cursor = '';
  do {
    signal.throwIfAborted();
    const response = await checked(await request(`${base(id)}/members${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`, { method: 'GET', signal }), 'Could not load people');
    const body = object(await response.json());
    for (const member of rows(body.members, row => person(row, id))) { if (ids.has(member.id)) throw new Error('Duplicate workspace member'); ids.add(member.id); result.push(member); }
    cursor = body.next_cursor == null ? '' : string(body.next_cursor);
    if (cursor && (cursors.has(cursor) || cursors.size >= 100)) throw new Error('Could not finish loading people'); cursors.add(cursor);
  } while (cursor);
  return result;
}
export async function fetchGroups(request: Request, id: string, signal: AbortSignal) {
  return rows(object(await (await checked(await request(`${base(id)}/groups`, { method: 'GET', signal }), 'Could not load groups')).json()).groups, parseGroup);
}
export async function fetchGroupRoster(request: Request, id: string, groupId: string, signal: AbortSignal): Promise<GroupRoster> {
  const response = await checked(await request(`${base(id)}/groups/${encodeURIComponent(groupId)}`, { method: 'GET', signal }), 'Could not load group members', true);
  const body = object(await response.json()), group = parseGroup(body.group), members = rows(body.members, row => ({ id: string(row.user_id), name: string(row.display_name), email: string(row.email) }));
  if (group.id !== groupId || group.count !== members.length) throw new Error('Invalid group roster');
  return { group, members };
}
export async function createGroup(request: Request, id: string, name: string, description: string, signal: AbortSignal) {
  if (!name.trim()) throw new Error('Name is required');
  const response = await checked(await request(`${base(id)}/groups`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: name.trim(), description: description.trim() || null }) }), 'Could not create group');
  return parseGroup(await response.json());
}
export async function deleteGroup(request: Request, id: string, groupId: string, signal: AbortSignal) {
  const response = await request(`${base(id)}/groups/${encodeURIComponent(groupId)}`, { method: 'DELETE', signal });
  if (response.status !== 404) await checked(response, 'Could not delete group');
}
export async function changeGroupMember(request: Request, id: string, groupId: string, userId: string, add: boolean, signal: AbortSignal) {
  const url = `${base(id)}/groups/${encodeURIComponent(groupId)}/members`;
  await checked(await request(add ? url : `${url}/${encodeURIComponent(userId)}`, add ? { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user_ids: [userId] }) } : { method: 'DELETE', signal }), 'Could not update group members', true);
}
export async function changeBulkRoles(request: Request, id: string, ids: string[], role: MemberRole, signal: AbortSignal) {
  if (!memberRoles.includes(role) || !ids.length || ids.length > 50 || new Set(ids).size !== ids.length) throw new Error('Select between 1 and 50 members');
  const response = await checked(await request(`${base(id)}/members/bulk-role`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user_ids: ids, role }) }), 'Could not change roles');
  const body = object(await response.json()), updated = count(body.updated_count), skipped = count(body.skipped_count);
  if (updated + skipped !== ids.length) throw new Error('Role changes could not be confirmed. Refresh people.');
  return { updated, skipped };
}
export async function transferOwnership(request: Request, id: string, userId: string, signal: AbortSignal) {
  const response = await checked(await request(`${base(id)}/transfer-owner`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ new_owner_user_id: userId }) }), 'Could not transfer ownership');
  const profile = parseWorkspaceProfile(await response.json(), id);
  if (profile.your_role !== 'admin') throw new Error('Ownership transfer was not confirmed. Refresh people.');
  return profile;
}
