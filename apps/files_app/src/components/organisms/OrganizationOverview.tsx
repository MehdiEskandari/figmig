import { AdminIcon } from '../atoms/AdminIcon';
import type { OrganizationOverview as Overview } from '../../features/organization-admin/types';

export function OrganizationOverview({ data }: { data: Overview }) {
  const tiles = [
    { icon: 'dashboard', label: 'Workspaces', value: data.workspace_count },
    { icon: 'people', label: `Members${data.admin_count > 0 ? ` (${data.admin_count} ${data.admin_count === 1 ? 'admin' : 'admins'})` : ''}`, value: data.member_count },
    { icon: 'people', label: 'Admins', value: data.admin_count },
    { icon: 'content', label: 'Documents', value: data.document_count },
    { icon: 'billing', label: 'Storage', value: data.storage_bytes_human || '0 B' },
  ];
  return <section className="admin-panel admin-panel--compact"><div className="admin-panel-header admin-panel-header--inline"><h3>Organization usage</h3></div><div className="admin-metric-list">{tiles.map(tile => <div className="admin-metric-row" key={tile.label}><AdminIcon name={tile.icon} /><span>{tile.label}</span><strong>{tile.value}</strong></div>)}</div></section>;
}
