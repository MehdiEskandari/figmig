import type { ProjectFolderModel } from '../../features/projects/projects-store';
export function ProjectPreview({ items }: { items: ProjectFolderModel['previews'] }) {
  return <span className="all-projects-card-preview" aria-hidden="true"><span className="all-projects-card-preview-grid">
    {Array.from({ length: 4 }, (_, index) => {
      const item = items[index];
      return item ? <span className="all-projects-file-tile has-file" title={item.title || 'Untitled'} key={index}>
        {item.thumb ? <img src={item.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span>{item.title || 'Untitled'}</span>}
      </span> : <span className="all-projects-file-tile is-empty" key={index} />;
    })}
  </span></span>;
}
