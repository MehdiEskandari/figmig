import { fileSelectionStore } from '../../features/selection/file-selection-controller';
import { withConfirmedOrder } from '../../features/documents/presentation-order';
import { useStore } from 'zustand';
import { fileOrderStore } from '../../features/file-order/controller';
import { CollectionTemplate } from '@figmig/ui';
import type { FileCollectionModel } from '../../features/documents/types';
import { FileCard } from '../organisms/FileCard';
import { FilesSkeleton } from '../organisms/FilesSkeleton';
import { FileCollectionFeedback } from '../organisms/FileCollectionFeedback';
import { documentCollectionStore } from '../../features/document-collection/controller';

export function FilesCollection({ cards, viewMode, draggableIds, renameId, loading, emptyMessage }: FileCollectionModel) {
  const order = useStore(fileOrderStore, state => state.order);
  const error = useStore(documentCollectionStore, state => state.error);
  const orderedCards = withConfirmedOrder(cards, order);
  const selectedIds = useStore(fileSelectionStore, state => state.ids);
  const selected = new Set(selectedIds);
  const draggable = new Set(draggableIds);
  return <><CollectionTemplate loading={loading} empty={cards.length === 0}
    loadingContent={<FilesSkeleton />}
    emptyContent={error ? null : <div className="files-empty-state" style={{ padding: 48, color: '#888', fontSize: 14 }}>{emptyMessage}</div>}>
    {orderedCards.map(card => <FileCard key={card.id} card={card} list={viewMode === 'list'} selected={selected.has(card.id)}
      selectionMode={selected.size > 0} draggable={draggable.has(card.id)} renaming={renameId === card.id} />)}
  </CollectionTemplate><FileCollectionFeedback /></>;
}
