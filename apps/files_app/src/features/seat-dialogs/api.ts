import { responseObject as object, responseString as string } from '../admin/response';
import type { RequestedRole, SeatDialogHost, SeatMember, SeatPlan, SeatRequestSource, SeatRole } from './types';
type Request = SeatDialogHost['request'];
export const seatPlans: readonly SeatPlan[] = ['professional', 'team', 'enterprise'];
export const seatRoles: readonly SeatRole[] = ['viewer', 'editor', 'admin'];
const workspaceUrl = (id: string) => `/v1/workspaces/${encodeURIComponent(id)}`;
async function checked(response: Response, fallback: string) {
  if (response.ok) return response;
  if (response.status === 403) throw new Error('Admin access required');
  let message = '';
  try { const body = object(await response.json()); message = typeof body.message === 'string' ? body.message : ''; } catch { /* keep the user-facing fallback */ }
  throw new Error(message || `${fallback} (${response.status})`);
}
export function parseSeatMember(value: unknown, id: string): SeatMember {
  const row = object(value);
  if (row.workspace_id !== id) throw new Error('Mismatched member workspace');
  if (![...seatRoles, 'owner'].includes(String(row.role))) throw new Error('Invalid member role');
  const user_id = string(row.user_id);
  if (!user_id) throw new Error('Invalid member identity');
  return { workspace_id: id, user_id, role: row.role as SeatMember['role'], display_name: string(row.display_name), email: string(row.email) };
}
export async function fetchSeatMembers(request: Request, id: string, signal: AbortSignal) {
  const members: SeatMember[] = [], identities = new Set<string>(), cursors = new Set<string>();
  let cursor = '';
  // The endpoint also supports old unpaged servers. Follow explicit cursors only,
  // rejecting a repeated cursor/identity instead of silently omitting members.
  do {
    signal.throwIfAborted();
    const response = await checked(await request(`${workspaceUrl(id)}/members${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`, { method: 'GET', signal }), 'Could not load members');
    const body = object(await response.json());
    if (!Array.isArray(body.members)) throw new Error('Invalid members response');
    for (const value of body.members) {
      const row = parseSeatMember(value, id);
      if (identities.has(row.user_id)) throw new Error('Duplicate member identity');
      identities.add(row.user_id); members.push(row);
    }
    cursor = body.next_cursor == null ? '' : string(body.next_cursor);
    if (cursor && (cursors.has(cursor) || cursors.size >= 100)) throw new Error('Could not finish loading members. Reopen this dialog.');
    cursors.add(cursor);
  } while (cursor);
  return members;
}
export async function changeSeatRole(request: Request, id: string, userId: string, role: SeatRole, signal: AbortSignal) {
  if (!seatRoles.includes(role)) throw new Error('Invalid member role');
  const response = await checked(await request(`${workspaceUrl(id)}/members/${encodeURIComponent(userId)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role }), signal }), 'Role change failed');
  const result = parseSeatMember(await response.json(), id);
  if (result.user_id !== userId || result.role !== role) throw new Error('Role change could not be confirmed. Reload members.');
  return result;
}
export async function removeSeatMember(request: Request, id: string, userId: string, signal: AbortSignal) {
  const response = await request(`${workspaceUrl(id)}/members/${encodeURIComponent(userId)}`, { method: 'DELETE', signal });
  if (response.status !== 404) await checked(response, 'Remove failed');
}
export function checkoutUrl(value: unknown) {
  if (typeof value !== 'string') throw new Error('Checkout response missing URL');
  let url: URL;
  try { url = new URL(value); } catch { throw new Error('Checkout response contains an invalid URL'); }
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Checkout response contains an unsafe URL');
  return url.href;
}
export async function startSeatCheckout(request: Request, id: string, plan: SeatPlan, seats: number, origin: string, signal: AbortSignal) {
  if (!seatPlans.includes(plan) || !Number.isInteger(seats) || seats < 1 || seats > 1000) throw new Error('Enter a whole number of seats from 1 to 1000');
  const response = await request('/v1/billing/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
    body: JSON.stringify({ workspace_id: id, plan, seats, success_url: `${origin}/files/?billing=success`, cancel_url: `${origin}/files/?billing=cancelled` }) });
  if (response.status === 503) throw new Error('Billing not configured on this server');
  await checked(response, 'Checkout failed');
  return checkoutUrl(object(await response.json()).checkout_url);
}
export async function sendSeatRequest(request: Request, id: string, userId: string, role: RequestedRole, source: SeatRequestSource, note: string, signal: AbortSignal) {
  if (!['editor', 'admin'].includes(role) || !['dashboard', 'create-file', 'edit-access', 'share'].includes(source) || note.length > 500) throw new Error('Invalid seat request');
  const response = await request(`${workspaceUrl(id)}/seat-requests`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
    body: JSON.stringify({ requested_role: role, source, ...(note.trim() ? { note: note.trim() } : {}) }) });
  if (response.status === 403) throw new Error('You no longer have access to this workspace');
  await checked(response, 'Request failed');
  const body = object(await response.json());
  if (!body.id || body.workspace_id !== id || (userId && body.user_id !== userId) || body.status !== 'pending' || body.requested_role !== role || body.source !== source) throw new Error('Seat request could not be confirmed. Try again.');
}
