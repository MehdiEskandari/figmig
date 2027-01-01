import { parsePlanLimits as limits } from '../admin/plan-limits';
import { responseObject as object, responseString as string, responseRows as rows } from '../admin/response';
import type { AdminReadHost } from '../admin/types';
import type { DashboardData, DashboardMetrics, DashboardOverview, PendingSeatRequest } from './types';

export class DashboardAccessError extends Error {}
function count(value: unknown, unlimited = false): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < (unlimited ? -1 : 0)) throw new Error('Invalid dashboard count');
  return value;
}
function optionalString(value: unknown) { return value == null ? null : string(value); }
function overview(value: unknown, id: string): DashboardOverview {
  const row = object(value), seats = object(row.seats), ai = object(row.ai_credits);
  if (row.workspace_id !== id) throw new Error('Mismatched dashboard workspace');
  return { workspace_id: id, workspace_name: string(row.workspace_name),
    seats: { total: count(seats.total), assigned: count(seats.assigned), available: count(seats.available), view_only: count(seats.view_only) },
    ai_credits: { people_using: count(ai.people_using), people_at_limit: count(ai.people_at_limit), reset_at: optionalString(ai.reset_at) } };
}
function metrics(value: unknown): DashboardMetrics {
  const row = object(value);
  return { document_count: count(row.document_count), draft_count: count(row.draft_count), trashed_count: count(row.trashed_count), project_count: count(row.project_count),
    member_count: count(row.member_count), admin_count: count(row.admin_count), comment_count: count(row.comment_count), storage_bytes: count(row.storage_bytes), storage_bytes_human: string(row.storage_bytes_human),
    top_contributors: rows(row.top_contributors, contributor => ({ id: string(contributor.user_id), user_id: string(contributor.user_id), display_name: string(contributor.display_name), document_count: count(contributor.document_count) })) };
}
async function read(request: AdminReadHost['request'], url: string, signal: AbortSignal, optional = false): Promise<unknown> {
  const response = await request(url, { method: 'GET', signal });
  if (optional && response.status === 404) return null;
  if (response.status === 403 || response.status === 404) throw new DashboardAccessError('Admin access required');
  if (!response.ok) throw new Error('Could not load dashboard');
  return response.json();
}
export async function fetchDashboard(request: AdminReadHost['request'], id: string, signal: AbortSignal): Promise<DashboardData> {
  const base = `/v1/workspaces/${encodeURIComponent(id)}/admin`;
  const response = await request(`${base}/dashboard`, { method: 'GET', signal });
  if (response.status === 403) throw new DashboardAccessError('Admin access required');
  if (response.status === 404) {
    const [ov, met, lim] = await Promise.all([read(request, `${base}/overview`, signal), read(request, `${base}/metrics`, signal), read(request, `${base}/plan-limits`, signal, true)]);
    return { overview: overview(ov, id), metrics: metrics(met), limits: lim === null ? null : limits(lim) };
  }
  if (!response.ok) throw new Error('Could not load dashboard');
  const data = object(await response.json());
  return { overview: overview(data.overview, id), metrics: metrics(data.metrics), limits: data.plan_limits == null ? null : limits(data.plan_limits) };
}
export async function fetchSeatRequests(request: AdminReadHost['request'], id: string, signal: AbortSignal): Promise<PendingSeatRequest[]> {
  const data = object(await read(request, `/v1/workspaces/${encodeURIComponent(id)}/seat-requests?status=pending`, signal));
  return rows(data.requests, row => {
    if (row.workspace_id !== id || row.status !== 'pending' || (row.requested_role !== 'editor' && row.requested_role !== 'admin')) throw new Error('Invalid pending seat request');
    return { id: string(row.id), workspace_id: id, user_id: string(row.user_id), user_email: string(row.user_email), user_display_name: string(row.user_display_name),
      current_role: string(row.current_role), requested_role: row.requested_role, source: string(row.source), note: optionalString(row.note), status: 'pending' as const, created_at: string(row.created_at) };
  });
}
export async function decideSeatRequest(request: AdminReadHost['request'], workspaceId: string, id: string, action: 'approve' | 'deny', signal: AbortSignal) {
  const response = await request(`/v1/workspaces/${encodeURIComponent(workspaceId)}/seat-requests/${encodeURIComponent(id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }), signal });
  if (!response.ok) {
    let message = `Seat request ${action} failed (${response.status})`;
    try { const body = object(await response.json()); if (typeof body.message === 'string' && body.message) message = body.message; } catch { /* retain safe status copy */ }
    throw new Error(message);
  }
  const result = object(await response.json());
  if (result.status !== (action === 'approve' ? 'approved' : 'denied')) throw new Error('Unexpected seat decision response');
}
