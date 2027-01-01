import { fileSelectionStore } from '../../features/selection/file-selection-controller';
import { useStore } from 'zustand';
import { Button } from '@figmig/ui';
import { projectsStore } from '../../features/projects/projects-store';
import { FilesSkeleton } from '../organisms/FilesSkeleton';
import { ProjectFolderCard } from '../organisms/ProjectFolderCard';
import { ProjectsUpgradeCard } from '../organisms/ProjectsUpgradeCard';
import { TrashedProjectRow } from '../organisms/TrashedProjectRow';
import { ProjectFileCard } from '../organisms/ProjectFileCard';
import { FileCollectionFeedback } from '../organisms/FileCollectionFeedback';
import { documentCollectionStore } from '../../features/document-collection/controller';
import { projectCollectionStore } from '../../features/project-collection/controller';
import { ProjectCollectionFeedback } from '../organisms/ProjectCollectionFeedback';

export function ProjectsPage() {
  const model = useStore(projectsStore, state => state.model);
  const commands = useStore(projectsStore, state => state.commands);
  const expanded = useStore(projectsStore, state => state.archivedExpanded);
  const selectedIds = useStore(fileSelectionStore, state => state.ids);
  const collectionError = useStore(documentCollectionStore, state => state.error);
  const projectReads = useStore(projectCollectionStore);
  if (!model) return null;
  if (model.loading || (model.kind === 'list' && projectReads.loading && !model.active.length && !model.archived.length)) {
    if (model.kind === 'trash') return <FilesSkeleton />;
    return <div className={model.kind === 'detail' ? 'project-detail-files-grid' : 'all-projects-grid-shell'}><FilesSkeleton /></div>;
  }
  if (model.kind === 'list') return <div className="all-projects-grid-shell" onClick={event => event.stopPropagation()}>
    <ProjectCollectionFeedback />
    {model.active.length ? model.active.map(project => <ProjectFolderCard key={project.id} project={project} commands={commands} />) : !projectReads.error && <div className="all-projects-empty-state">No active projects in this workspace.</div>}
    {model.showUpgrade && <ProjectsUpgradeCard open={anchor => commands?.upgrade(anchor)} />}
    {model.showArchived && <section className="all-projects-archived" id="sidebar-archived-section">
      <Button id="sidebar-archived-toggle" className="all-projects-archived-toggle" data-archived-toggle="" aria-expanded={expanded} aria-controls="sidebar-archived-list" onClick={() => { projectsStore.getState().setArchivedExpanded(!expanded); if (!expanded) commands?.expandArchive(); }}>
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" style={{ transform: `rotate(${expanded ? 90 : 0}deg)` }}><path d="M6 4 l4 4 l-4 4 z" fill="currentColor" /></svg><span>{projectReads.archivedFetched || model.archived.length ? `Archived (${model.archived.length})` : 'Archived'}</span>
      </Button>
      <div id="sidebar-archived-list" className="all-projects-archived-grid" hidden={!expanded}><ProjectCollectionFeedback archive />{model.archived.length ? model.archived.map(project => <ProjectFolderCard key={project.id} project={project} commands={commands} />) : projectReads.archivedFetched && !projectReads.archiveLoading && !projectReads.archiveError && <div className="all-projects-empty-state">No archived projects.</div>}</div>
    </section>}
    <FileCollectionFeedback previews />
  </div>;
  if (model.kind === 'trash') {
    if (model.error) return <div className="project-trash-state" role="alert" onClick={event => event.stopPropagation()}><span>{model.error}</span><Button data-project-trash-retry="" onClick={() => commands?.retryTrash()}>Retry</Button></div>;
    if (!model.projects.length) return <div className="project-trash-state">No trashed projects.</div>;
    return <section className="project-trash-list" role="list" aria-label="Trashed projects" onClick={event => event.stopPropagation()}>{model.projects.map(project => <TrashedProjectRow key={project.id} project={project} canManage={model.canManage} commands={commands} />)}</section>;
  }
  return <div className="project-detail-shell">
    <ProjectCollectionFeedback />
    {model.cards.length ? <div className="project-detail-files-grid">{model.cards.map(card => <ProjectFileCard key={card.id} card={card} renaming={model.renameId === card.id} selected={selectedIds.includes(card.id)} />)}</div>
      : collectionError ? null : <div className="project-detail-empty-state"><div className="project-detail-empty-title">No files in this project yet.</div><div className="project-detail-empty-copy">{`Files added to ${model.name || 'this project'} will appear here.`}</div></div>}
    <FileCollectionFeedback />
  </div>;
}
