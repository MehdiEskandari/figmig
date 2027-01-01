import { useStore } from 'zustand';
import { Button } from '@figmig/ui';
import { collectionControlsStore, type FilterKind } from '../../features/documents/collection-controls-store';
import { CollectionControlIcon } from '../atoms/CollectionControlIcon';

export function CollectionFilterChip({ kind, labelId }: { kind: FilterKind; labelId: string }) {
  const label = useStore(collectionControlsStore, (s) => kind === 'tag-filter' ? s.tagLabel : s.labels[kind]);
  const visible = useStore(collectionControlsStore, (s) => s.visibleFilters.includes(kind));
  const open = useStore(collectionControlsStore, (s) => s.menu === kind);
  return <div className={`filter-chip-shell${open ? ' is-open' : ''}`} data-filter-kind={kind} hidden={!visible} id={kind === 'tag-filter' ? 'tag-filter-chip' : undefined}>
    <Button className={`filter-chip-button${open ? ' is-open' : ''}`} id={kind === 'tag-filter' ? 'tag-filter-button' : undefined}
      aria-haspopup={kind === 'sort' ? 'menu' : 'listbox'} aria-expanded={open} data-filter-menu={kind} aria-labelledby={labelId}
      onClick={(event) => { event.stopPropagation(); collectionControlsStore.getState().commands?.openFilter(kind, event.currentTarget); }} />
    <div className="filter-chip-content"><span className="filter-chip-title" id={labelId}>{label}</span><CollectionControlIcon name="chevron" /></div>
  </div>;
}
