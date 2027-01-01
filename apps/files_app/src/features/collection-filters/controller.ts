import { sidebarStore } from '../sidebar/sidebar-store';
import { createCollectionFiltersStore, type CollectionFiltersHost } from './store';
let host: CollectionFiltersHost | null = null;
export const collectionFiltersStore = createCollectionFiltersStore({
  scope: () => host?.scope() || { identity: '', workspaceId: '' },
  route: () => host?.route() || 'recents',
  request: (url, init) => host ? host.request(url, init) : Promise.reject(new Error('Files filters transport unavailable')),
  persist: (key, value) => host?.persist(key, value),
  changed: effect => host?.changed(effect),
  catalogChanged: kind => host?.catalogChanged(kind),
  dismiss: () => host?.dismiss(),
});
export function connectCollectionFilters(next: CollectionFiltersHost) { collectionFiltersStore.getState().dispose(); host = next; }

// Draft text is sidebar presentation state. When its captured account/workspace
// retires, restore the committed query so canceled input cannot masquerade as an
// active collection filter in the next scope.
collectionFiltersStore.subscribe((state, previous) => {
  if (state.searchResetRevision !== previous.searchResetRevision) sidebarStore.getState().resetSearch(state.values.query);
});
