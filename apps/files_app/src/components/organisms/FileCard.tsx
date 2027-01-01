import { fileCardEvents } from '../../features/selection/card-events';
import { fileSelectionStore, fileCardCommands } from '../../features/selection/file-selection-controller';
import { fileOrderStore } from '../../features/file-order/controller';
import { useStore } from 'zustand';
import { fileMetadataStore } from '../../features/file-metadata/controller';
import type { FileCardModel } from '../../features/documents/types';
import { CardSelection } from '../atoms/CardSelection';
import { FileTypeIcon } from '../atoms/FileTypeIcon';
import { FileCardActions } from '../molecules/FileCardActions';
import { FileCardTitle } from '../molecules/FileCardTitle';
import { FileTags } from '../molecules/FileTags';
import { FileThumbnail } from '../molecules/FileThumbnail';

interface FileCardProps {
  card: FileCardModel;
  list: boolean;
  selected: boolean;
  selectionMode: boolean;
  draggable: boolean;
  renaming: boolean;
}

export function FileCard({ card, list, selected, selectionMode, draggable, renaming }: FileCardProps) {
  const busy = useStore(fileMetadataStore, state => state.statuses[card.id]?.busy || false);
  const dragging = useStore(fileOrderStore, state => state.sourceId === card.id);
  const dragTarget = useStore(fileOrderStore, state => state.targetId === card.id);
  const ordering = useStore(fileOrderStore, state => state.busy);
  const className = ['file-card', dragging && 'dragging', dragTarget && 'is-drag-target', list && 'file-card--list', selected && 'is-selected', selectionMode && 'is-selection-mode'].filter(Boolean).join(' ');
  const actions = <FileCardActions id={card.id} starred={Boolean(card.starred)} list={list} onMenu={anchor => fileCardCommands.menu(card.id, anchor)} />;
  const copy = <div className={`file-copy${list ? ' file-copy--list' : ''}`}>
    <FileCardTitle id={card.id} title={card.title} list={list} renaming={renaming} />
    <div className={`file-edited${list ? ' file-edited--list' : ''}`}>{card.edited}</div>
    <FileTags id={card.id} tags={card.tags} onFilter={fileCardCommands.filterTag} />
  </div>;
  return <article {...fileCardEvents(card.id)} aria-pressed={selected} className={className} data-card-id={card.id} aria-busy={busy} draggable={draggable && !busy && !ordering} tabIndex={0} aria-label={card.title} role="button"
    onDragStart={event => { if (!fileOrderStore.getState().start(card.id)) { event.preventDefault(); return; } event.dataTransfer.setData('text/plain', card.id); event.dataTransfer.effectAllowed = 'move'; }}
    onDragOver={event => { if (fileOrderStore.getState().over(card.id)) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; } }}
    onDragLeave={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) fileOrderStore.getState().leave(card.id); }}
    onDrop={event => { if (!fileOrderStore.getState().sourceId) return; event.preventDefault(); event.stopPropagation(); const rect = event.currentTarget.getBoundingClientRect(); void fileOrderStore.getState().drop(card.id, event.clientX > rect.left + rect.width / 2); }}
    onDragEnd={() => fileOrderStore.getState().end()}>
    <FileThumbnail card={card} list={list}>
      <CardSelection id={card.id} selected={selected} selectionMode={selectionMode} onSelect={shift => fileSelectionStore.getState().activate(card.id, { shift, checkbox: true })} />
      {!list && actions}
    </FileThumbnail>
    {list ? <><FileTypeIcon type={card.type} list />{copy}{actions}</>
      : <div className="file-meta"><FileTypeIcon type={card.type} />{copy}</div>}
  </article>;
}
