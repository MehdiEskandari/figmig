import { CollectionTabs } from '../organisms/CollectionTabs';
import { CollectionFilterChip } from '../molecules/CollectionFilterChip';
import { CollectionViewToggle } from '../molecules/CollectionViewToggle';
import type { FilterKind } from '../../features/documents/collection-controls-store';

const filters: readonly [FilterKind, string][] = [
  ['tag-filter', 'filter-tag-filter-label'], ['sharedWith', 'filter-shared-with-label'], ['audience', 'filter-audience-label'],
  ['organizations', 'filter-organizations-label'], ['files', 'filter-files-label'], ['sort', 'filter-sort-label'], ['sharedDate', 'filter-shared-date-label'],
];
export function CollectionControls() {
  return <><CollectionTabs /><div className="filter-bar" aria-label="Filters">
    {filters.map(([kind, labelId]) => <CollectionFilterChip key={kind} kind={kind} labelId={labelId} />)}
    <CollectionViewToggle />
  </div></>;
}
