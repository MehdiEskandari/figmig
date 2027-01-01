import { AdminIcon } from '../atoms/AdminIcon';
import type { AdminAuditEntry } from '../../features/admin/types';
import { adminAvatarTone, adminDateTitle, formatAdminLastActive, humanizeAdminActivityAction } from '../../features/admin/presentation';

export function AdminAuditLog({ entries, scope = 'organization' }: { entries: AdminAuditEntry[]; scope?: 'organization' | 'workspace' }) {
  const label = scope === 'organization' ? 'Organization activity' : 'Workspace activity';
  if (!entries.length) return <div className="admin-content-empty"><AdminIcon name="activity" /><strong>No activity yet</strong><span>{scope === 'organization' ? 'When members, workspaces, or documents change, the audit trail surfaces here.' : 'When members, documents, or sharing change, the audit trail surfaces here so admins can see what happened.'}</span></div>;
  return <div className="admin-table admin-table--activity" aria-label={label} role="table"><div className="admin-table-head" role="row">{['When', 'Who', 'Action', 'Target'].map(title => <span role="columnheader" key={title}>{title}</span>)}</div>
    {entries.map(entry => {
      const actor = entry.actor_display_name || (entry.actor_user_id ? (scope === 'organization' ? 'Org member' : 'Workspace member') : 'Removed member');
      const removed = !entry.actor_display_name && !entry.actor_user_id;
      const slug = entry.target_id?.split('-')[0]; const target = entry.note || (slug ? `${entry.target_type} · ${slug}` : entry.target_type || '—');
      return <div className="admin-table-row" role="row" key={entry.id} data-admin-audit-id={entry.id} data-org-audit-id={scope === 'organization' ? entry.id : undefined}><span role="cell" title={adminDateTitle(entry.created_at)}>{formatAdminLastActive(entry.created_at)}</span>
        <span className="admin-person-cell admin-person-cell--activity" role="cell"><span className={`admin-person-avatar admin-person-avatar--${adminAvatarTone(actor)}${removed ? ' admin-person-avatar--removed' : ''}`}>{(actor.trim().charAt(0) || '?').toUpperCase()}</span><span className="admin-person-copy"><strong>{actor}</strong></span></span>
        <span role="cell">{humanizeAdminActivityAction(entry.action)}</span><span className="admin-activity-target" role="cell">{target}</span>
      </div>;
    })}
  </div>;
}
