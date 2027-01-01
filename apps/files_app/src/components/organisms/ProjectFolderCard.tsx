import { Button } from '@figmig/ui';
import type { ProjectFolderModel, ProjectsCommands } from '../../features/projects/projects-store';
import { BulkActionIcon } from '../atoms/BulkActionIcon';
import { ProjectPreview } from '../molecules/ProjectPreview';
export function ProjectFolderCard({ project, commands }: { project: ProjectFolderModel; commands: ProjectsCommands | null }) {
  return <div className={`project-tile-wrap all-projects-card${project.archived ? ' is-archived' : ''}`} data-project-tile-id={project.id} aria-busy={project.busy || undefined}
    onContextMenu={event => { event.preventDefault(); event.stopPropagation(); commands?.menu(project.id, event.currentTarget.querySelector<HTMLElement>('[data-project-menu]') || event.currentTarget, { x: event.clientX, y: event.clientY }); }}
    onKeyDown={event => { if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) { event.preventDefault(); event.stopPropagation(); const anchor = event.target as HTMLElement; const rect = anchor.getBoundingClientRect(); commands?.menu(project.id, anchor, { x: rect.right, y: rect.bottom }); } }}>
    <Button className={`all-projects-card-favorite${project.favorite.isStarred ? ' is-active' : ''}`} data-project-tile-star={project.id} aria-label={project.favorite.label} aria-pressed={project.favorite.isStarred} aria-disabled={project.busy || undefined} title={project.favorite.label} onClick={() => { if (!project.busy) commands?.star(project.id); }}><BulkActionIcon kind="star" /></Button>
    <Button className="project-tile all-projects-card-button" data-project-id={project.id} aria-label={project.name} onClick={() => commands?.open(project.id)}>
      <ProjectPreview items={project.previews} />
      <span className="all-projects-card-copy"><span className="all-projects-card-title">{project.name}{project.archived && <span className="all-projects-card-state">(archived)</span>}</span>{project.countLabel && <span className="all-projects-card-subtitle">{project.countLabel}</span>}</span>
    </Button>
    <Button className="project-tile-menu all-projects-card-menu" data-project-menu={project.id} aria-label={`More actions for ${project.name}`} onClick={event => commands?.menu(project.id, event.currentTarget)}><BulkActionIcon kind="more" /></Button>
  </div>;
}
