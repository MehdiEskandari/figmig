import { collectionFiltersStore } from '../features/collection-filters/controller';
import { sortFiles, type SortableFile } from '../features/collection-filters/policy';
export { connectCollectionFilters } from '../features/collection-filters/controller';
export const initializeCollectionFilters = (prefs: unknown, community?: boolean) => collectionFiltersStore.getState().initialize(prefs, community);
export const hydrateCollectionFilters = (prefs: unknown) => collectionFiltersStore.getState().hydrate(prefs);
export const syncCollectionFilters = () => collectionFiltersStore.getState().syncScope();
export const selectCollectionFilter = (kind: unknown, value: unknown) => collectionFiltersStore.getState().select(kind, value);
export const selectCollectionTag = (value: unknown) => collectionFiltersStore.getState().selectTag(value);
export const selectCollectionSearchType = (value: unknown) => collectionFiltersStore.getState().selectSearchType(value);
export const scheduleCollectionQuery = (value: unknown) => collectionFiltersStore.getState().scheduleQuery(value);
export const cancelCollectionQuery = () => collectionFiltersStore.getState().cancelQuery();
export const resetCollectionWorkspaceFilters = () => collectionFiltersStore.getState().resetWorkspace();
export const invalidateCollectionTags = () => collectionFiltersStore.getState().invalidateTags();
export const loadCollectionTags = () => collectionFiltersStore.getState().loadTags();
export const refreshCollectionOrganizations = () => collectionFiltersStore.getState().refreshOrganizations();
export const replaceCollectionOrganizations = (rows: unknown) => collectionFiltersStore.getState().replaceOrganizations(rows);
export const collectionFilterMenu = (kind: string) => collectionFiltersStore.getState().menu(kind);
export function sortCollectionFiles<T extends SortableFile>(cards: readonly T[], route: string): T[] {
  const values = collectionFiltersStore.getState().values;
  return sortFiles(cards, route === 'drafts' ? values.draftsSort : values.labels);
}
export function installCollectionFilterAliases() {
  const values = () => collectionFiltersStore.getState().values;
  const readers = {
    filterState: () => values().labels, projectSortState: () => values().projectSort, draftsSortState: () => values().draftsSort,
    activeSearchQuery: () => values().query, activeTagFilter: () => values().tag, activeOrgFilterId: () => values().organization, activeFilesKindFilter: () => values().kind,
    workspaceTagsState: () => collectionFiltersStore.getState().tags, apiOrganizations: () => collectionFiltersStore.getState().organizations,
  };
  for (const [name, get] of Object.entries(readers)) Object.defineProperty(window, name, { configurable: true, get });
}
