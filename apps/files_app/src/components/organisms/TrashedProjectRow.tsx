import { Button } from '@figmig/ui';
import type { ProjectsCommands, TrashedProjectModel } from '../../features/projects/projects-store';
import { BulkActionIcon } from '../atoms/BulkActionIcon';
export function TrashedProjectRow({ project, canManage, commands }: { project: TrashedProjectModel; canManage: boolean; commands: ProjectsCommands | null }) {
  const disabled = Boolean(project.busy) || !canManage;
  return <article className="project-trash-row" role="listitem" data-trashed-project-id={project.id}>
    <span className="project-trash-folder" aria-hidden="true"><BulkActionIcon kind="move" /></span>
    <span className="project-trash-copy"><strong>{project.name || 'Untitled project'}</strong><span>{project.dateLabel}</span>{project.error && <span className="project-trash-error" role="alert">{project.error}</span>}{!canManage && <span className="project-trash-permission">Only workspace admins can restore or permanently delete projects.</span>}</span>
    <span className="project-trash-actions"><Button data-project-trash-restore={project.id} disabled={disabled} onClick={() => commands?.restore(project.id)}>{project.busy === 'restore' ? 'Restoring…' : 'Restore'}</Button><Button className="is-danger" data-project-trash-purge={project.id} disabled={disabled} onClick={event => commands?.purge(project.id, event.currentTarget)}>{project.busy === 'purge' ? 'Deleting…' : 'Delete permanently'}</Button></span>
  </article>;
}
