import { adminAvatarTone, formatAdminLastActive } from '../../features/admin/presentation';
import { contentName, projectContentHref } from '../../features/workspace-content/presentation';
import type { ContentRecord } from '../../features/workspace-content/types';
export function ContentTableRow({ row }: { row: ContentRecord }) {
  const name = contentName(row);
  return <div className="content-data-row" role="row" data-content-row={row.id}>
    <div className="content-person" role="cell">{row.kind === 'drafts' && <span className={`admin-person-avatar admin-person-avatar--${adminAvatarTone(name)}`} aria-hidden="true">{Array.from(name)[0]?.toLocaleUpperCase() || '?'}</span>}
      <div className="content-person-copy">{row.kind === 'projects' ? <a href={projectContentHref(row.id)}>{name}</a> : <strong>{name}</strong>}<span>{row.kind === 'drafts' ? row.email : row.archived ? 'Archived' : 'Active'}</span></div>
    </div><span role="cell">{row.files} {row.files === 1 ? 'file' : 'files'}</span><span role="cell">{row.updatedAt ? formatAdminLastActive(row.updatedAt) : 'No activity yet'}</span>
  </div>;
}
