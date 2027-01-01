import { AdminIcon } from '../atoms/AdminIcon';
import { PlanLimitBadge } from '../atoms/PlanLimitBadge';
import { AdminPanel } from '../molecules/AdminPanel';
import { documentCapacity } from '../../features/workspace-dashboard/presentation';
import { adminAvatarTone } from '../../features/admin/presentation';
import type { DashboardData } from '../../features/workspace-dashboard/types';

export function DashboardUsage({ data }: { data: DashboardData }) {
  const { metrics: m, limits } = data, cap = documentCapacity(limits);
  const badge = (current: number, maximum: number, label: string) => <>{' \u00a0 '}<PlanLimitBadge current={current} max={maximum} label={label} /></>;
  return <>
    <AdminPanel title="Workspace usage"><div className="admin-metric-list">
      <div className="admin-metric-row"><AdminIcon name="content" /><span>{`${m.document_count} ${m.document_count === 1 ? 'document' : 'documents'} · ${m.draft_count} ${m.draft_count === 1 ? 'draft' : 'drafts'} · ${m.trashed_count} in trash`}{limits && cap !== null && badge(limits.current_document_count, cap, 'documents')}</span><strong>{m.document_count}</strong></div>
      <div className="admin-metric-row"><AdminIcon name="dashboard" /><span>Projects{limits && badge(limits.current_project_count, limits.max_projects_per_workspace, 'projects')}</span><strong>{m.project_count}</strong></div>
      <div className="admin-metric-row"><AdminIcon name="people" /><span>{`Members${m.admin_count > 0 ? ` (${m.admin_count} ${m.admin_count === 1 ? 'admin' : 'admins'})` : ''}`}{limits && badge(limits.current_member_count, limits.max_workspace_members, 'members')}</span><strong>{m.member_count}</strong></div>
      <div className="admin-metric-row"><AdminIcon name="activity" /><span>Comments</span><strong>{m.comment_count}</strong></div>
      <div className="admin-metric-row"><AdminIcon name="billing" /><span>Storage</span><strong>{m.storage_bytes_human}</strong></div>
    </div></AdminPanel>
    <AdminPanel title="Top contributors"><div className="admin-metric-list">
      {m.top_contributors.length ? m.top_contributors.slice(0, 5).map(person => {
        const name = person.display_name || 'Member';
        return <div key={person.user_id} className="admin-person-cell admin-person-cell--dashboard"><span className={`admin-person-avatar admin-person-avatar--${adminAvatarTone(name)}`}>{name.trim().charAt(0).toUpperCase() || '?'}</span>
          <span className="admin-person-copy"><strong>{name}</strong><span className="admin-contributor-count">{`${person.document_count} ${person.document_count === 1 ? 'document' : 'documents'}`}</span></span></div>;
      }) : <div className="admin-empty-copy"><strong>No contributors yet</strong><span>Once members start creating documents, the most active will show up here.</span></div>}
    </div></AdminPanel>
  </>;
}
