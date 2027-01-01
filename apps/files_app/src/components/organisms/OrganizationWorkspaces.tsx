import { AdminIcon } from '../atoms/AdminIcon';
import type { OrganizationWorkspace } from '../../features/organization-admin/types';
import { adminDateTitle, formatAdminLastActive } from '../../features/admin/presentation';

export function OrganizationWorkspaces({ rows }: { rows: OrganizationWorkspace[] }) {
  if (!rows.length) return <div className="admin-content-empty"><AdminIcon name="dashboard" /><strong>No workspaces yet</strong><span>Once a workspace is created under this org, it shows up here.</span></div>;
  return <div className="admin-table admin-table--activity admin-table--org-workspaces" aria-label="Organization workspaces" role="table"><div className="admin-table-head" role="row">{['Name', 'Plan', 'Members', 'Documents', 'Created'].map(label => <span key={label} role="columnheader">{label}</span>)}</div>
    {rows.map(row => <div className="admin-table-row" role="row" key={row.id} data-org-workspace-id={row.id}>
      <span role="cell"><strong>{row.name || 'Untitled workspace'}</strong></span><span role="cell">{row.plan || '—'}</span><span role="cell">{row.member_count}</span><span role="cell">{row.document_count}</span><span role="cell" title={adminDateTitle(row.created_at)}>{row.created_at ? formatAdminLastActive(row.created_at) : '—'}</span>
    </div>)}
  </div>;
}
