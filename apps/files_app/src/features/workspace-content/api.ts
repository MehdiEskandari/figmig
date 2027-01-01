import { responseObject as object, responseString as string, responseRows as rows } from '../admin/response';
import type { ContentHost, DraftOwner, ConnectedProject } from './types';
export class ContentAccessError extends Error {}
function count(value: unknown) { if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new Error('Invalid content count'); return value; }
function date(value: unknown) { const text = string(value); if (!Number.isFinite(Date.parse(text))) throw new Error('Invalid content activity date'); return text; }
async function read(host: ContentHost['request'], id: string, endpoint: string, signal: AbortSignal) {
  const response = await host(`/v1/workspaces/${encodeURIComponent(id)}/admin/${endpoint}`, { method: 'GET', signal });
  if (response.status === 403 || response.status === 404) throw new ContentAccessError('Admin access required');
  if (!response.ok) throw new Error('Content unavailable');
  return object(await response.json());
}
export async function fetchDraftOwners(request: ContentHost['request'], id: string, signal: AbortSignal): Promise<DraftOwner[]> {
  const data = await read(request, id, 'unassigned-drafts', signal);
  return rows(data.owners, row => ({ kind: 'drafts', id: string(row.owner_user_id), name: string(row.display_name), email: string(row.email), files: count(row.files_count), updatedAt: date(row.latest_updated_at) }));
}
export async function fetchConnectedProjects(request: ContentHost['request'], id: string, signal: AbortSignal): Promise<ConnectedProject[]> {
  const data = await read(request, id, 'connected-projects', signal);
  return rows(data.projects, row => {
    if (typeof row.archived !== 'boolean') throw new Error('Invalid project status');
    return { kind: 'projects', id: string(row.project_id), name: string(row.name), files: count(row.files_count), updatedAt: row.latest_updated_at == null ? null : date(row.latest_updated_at), archived: row.archived };
  });
}
