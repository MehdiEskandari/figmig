import { createNavigationStore, type NavigationHost } from './store';
let host: NavigationHost | null = null;
export const navigationStore = createNavigationStore({
  replaceHash: hash => host?.replaceHash(hash),
  persistRoute: route => host?.persistRoute(route),
  changed: state => host?.changed(state),
  loadDocuments: () => host?.loadDocuments(),
  loadProjects: () => host?.loadProjects(),
});
export function connectFilesNavigation(next: NavigationHost) { host = next; }
