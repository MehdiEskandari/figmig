import { navigationStore } from '../features/navigation/controller';
import type { NavigationSnapshot } from '../features/navigation/routes';
export { connectFilesNavigation } from '../features/navigation/controller';
export { parseFilesHash, isFilesRoute, isFilesTab, isAdminPage } from '../features/navigation/routes';
export const getFilesNavigation = () => navigationStore.getState().current;
export const initializeFilesNavigation = (hash: string, savedRoute?: unknown) => navigationStore.getState().initialize(hash, savedRoute);
export const hydrateFilesNavigationPreference = (savedRoute: unknown) => navigationStore.getState().hydratePreference(savedRoute);
export const restoreFilesNavigation = (snapshot: NavigationSnapshot) => navigationStore.getState().restore(snapshot);
export const navigateFilesPage = (route: unknown) => navigationStore.getState().page(route);
export const navigateFilesTab = (tab: unknown) => navigationStore.getState().filesTab(tab);
export const navigateTrashTab = (tab: unknown) => navigationStore.getState().trashTab(tab);
export const navigateAdminPage = (page: unknown) => navigationStore.getState().admin(page);
export const navigateProject = (id: unknown) => navigationStore.getState().project(id);
export const navigateOrganization = (id: unknown, tab?: unknown) => navigationStore.getState().organization(id, tab);
export const navigateOrganizationTab = (tab: unknown) => navigationStore.getState().organizationTab(tab);
export const clearProjectNavigationFilter = (id?: string) => navigationStore.getState().clearProjectFilter(id);
export const publishFilesHash = () => navigationStore.getState().publishHash();
export function installNavigationAliases() {
  const fields = { activePageRoute: 'route', activeFilesTab: 'tab', activeTrashTab: 'trashTab', activeAdminPage: 'adminPage', activeProjectDetailId: 'projectId', activeProjectFilterId: 'projectFilterId' } as const;
  for (const [name, field] of Object.entries(fields)) {
    Object.defineProperty(window, name, { configurable: true, get: () => getFilesNavigation()[field] });
  }
}
let dispose: (() => void) | undefined;
export function startFilesNavigation() {
  dispose?.();
  const onHash = () => navigationStore.getState().acceptHash(window.location.hash);
  window.addEventListener('hashchange', onHash);
  dispose = () => window.removeEventListener('hashchange', onHash);
  return dispose;
}
