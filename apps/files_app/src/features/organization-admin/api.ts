import { parseAuditEntries, responseObject as object, responseString as string, responseRows as rows } from '../admin/response';
import type { OrganizationData, OrganizationHost, OrganizationOverview, OrganizationTab, OrganizationWorkspace } from './types';

export class OrganizationAccessError extends Error {}
function count(value: unknown): number { if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new Error('Invalid organization count'); return value; }
export async function fetchOrganization<Tab extends OrganizationTab>(request: OrganizationHost['request'], id: string, tab: Tab, signal: AbortSignal): Promise<OrganizationData[Tab]> {
  const response = await request(`/v1/organizations/${encodeURIComponent(id)}/admin/${tab}`, { method: 'GET', signal });
  if ([403, 404].includes(response.status)) throw new OrganizationAccessError('Organization unavailable');
  if (!response.ok) throw new Error('Could not load organization');
  const data = object(await response.json());
  let result: OrganizationData[OrganizationTab];
  if (tab === 'overview') {
    const overview: OrganizationOverview = { organization_id: string(data.organization_id), organization_name: string(data.organization_name),
      workspace_count: count(data.workspace_count), member_count: count(data.member_count), admin_count: count(data.admin_count), document_count: count(data.document_count), storage_bytes: count(data.storage_bytes), storage_bytes_human: string(data.storage_bytes_human) };
    if (overview.organization_id !== id) throw new Error('Mismatched organization response');
    result = overview;
  } else if (tab === 'workspaces') {
    result = rows<OrganizationWorkspace>(data.workspaces, row => ({ id: string(row.id), name: string(row.name), plan: string(row.plan), member_count: count(row.member_count), document_count: count(row.document_count), created_at: string(row.created_at) }));
  } else {
    result = parseAuditEntries(data);
  }
  return result as OrganizationData[Tab];
}
