import { fileCardEvents } from '../../features/selection/card-events';
import { fileCardCommands } from '../../features/selection/file-selection-controller';
import { useStore } from 'zustand';
import { fileMetadataStore } from '../../features/file-metadata/controller';
import type { FileCardModel } from '../../features/documents/types';
import { FileTypeIcon } from '../atoms/FileTypeIcon';
import { FileCardActions } from '../molecules/FileCardActions';
import { FileTags } from '../molecules/FileTags';
import { FileCardTitle } from '../molecules/FileCardTitle';
export function ProjectFileCard({ card, selected, renaming }: { card: FileCardModel; selected: boolean; renaming: boolean }) {
  const busy = useStore(fileMetadataStore, state => state.statuses[card.id]?.busy || false);
  return <article className={`project-detail-file-card${selected ? ' is-selected' : ''}`} data-card-id={card.id} aria-busy={busy} tabIndex={0} aria-label={card.title} role="button" aria-pressed={selected}
    {...fileCardEvents(card.id)}>
    <div className={`project-detail-file-thumb ${card.fit === 'contain' ? 'is-contain' : 'is-cover'}`} style={{ background: card.background || undefined, padding: card.padding || undefined, position: 'relative' }}>
      <img src={card.thumb || undefined} alt={card.title} loading="lazy" referrerPolicy="no-referrer" />
      <FileCardActions id={card.id} starred={Boolean(card.starred)} list={false} project />
    </div>
    <div className="project-detail-file-meta"><FileTypeIcon type={card.type} /><div className="project-detail-file-copy">
      <FileCardTitle id={card.id} title={card.title} list={false} renaming={renaming} titleClassName="project-detail-file-title" />
      <div className="project-detail-file-edited">{card.edited}</div>
      <FileTags id={card.id} tags={card.tags} onFilter={fileCardCommands.filterTag} />
    </div></div>
  </article>;
}
