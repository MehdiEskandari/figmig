import { createStore } from 'zustand/vanilla';
import { isOrganizationTab } from '../organization-admin/types';
import { defaultNavigation, filesHash, initialFilesNavigation, isAdminPage, isFilesRoute, isFilesTab, parseFilesHash, routeId, type NavigationSnapshot } from './routes';

export interface NavigationHost {
  replaceHash(hash: string): void;
  persistRoute(route: string): void;
  changed(state: NavigationSnapshot): void;
  loadDocuments(): void | Promise<void>;
  loadProjects(): void | Promise<void>;
}
interface NavigationState {
  current: NavigationSnapshot;
  initialize(hash: string, savedRoute?: unknown): void;
  hydratePreference(savedRoute: unknown): boolean;
  restore(snapshot: NavigationSnapshot): void;
  page(route: unknown): void;
  filesTab(tab: unknown): void;
  trashTab(tab: unknown): void;
  admin(page: unknown): void;
  project(id: unknown): void;
  organization(id: unknown, tab?: unknown): void;
  organizationTab(tab: unknown): void;
  clearProjectFilter(id?: string): void;
  acceptHash(hash: string): void;
  publishHash(): void;
}
export function createNavigationStore(host: NavigationHost) {
  let initialHashIntent = false, navigationTouched = false;
  return createStore<NavigationState>()((set, get) => {
    function persist(state: NavigationSnapshot) {
      if (!['admin', 'org-admin', 'project'].includes(state.route)) host.persistRoute(state.route);
    }
    function publish(next: NavigationSnapshot, fromHash = false) {
      navigationTouched = true;
      set({ current: next });
      if (!fromHash) host.replaceHash(filesHash(next));
      persist(next);
      // Retire old UI/collection scope before either read can publish. Async
      // ownership and error feedback belong to the collection stores themselves.
      host.changed(next);
      if (next.route === 'all-projects' || next.route === 'project') void host.loadProjects();
      if (next.route !== 'admin' && next.route !== 'org-admin') void host.loadDocuments();
    }
    return {
      current: defaultNavigation(),
      initialize(hash, savedRoute) {
        initialHashIntent = !!String(hash || '').replace(/^#/, '');
        navigationTouched = false;
        set({ current: initialFilesNavigation(hash, savedRoute) });
      },
      hydratePreference(savedRoute) {
        if (initialHashIntent || navigationTouched || typeof savedRoute !== 'string'
          || !['recents', 'all-projects', 'drafts', 'trash'].includes(savedRoute)) return false;
        const next = initialFilesNavigation('', savedRoute);
        if (next.route === get().current.route) return false;
        set({ current: next });
        // Bootstrap owns the first workspace-scoped reads. Hydration changes
        // presentation only and must not persist an echo or create history.
        host.changed(next);
        return true;
      },
      restore(current) { set({ current: { ...current } }); },
      publishHash() { host.replaceHash(filesHash(get().current)); persist(get().current); },
      page(route) {
        if (!isFilesRoute(route)) return;
        navigationTouched = true;
        const current = get().current;
        if (route === 'org-admin') { if (current.orgId) get().organization(current.orgId, current.orgTab); else get().page('recents'); return; }
        if (route === 'project') { if (current.projectId) get().project(current.projectId); else get().page('all-projects'); return; }
        if (route === current.route && route !== 'admin') { persist(current); return; }
        publish({ ...current, route, projectId: null, projectFilterId: null });
      },
      filesTab(tab) {
        if (!isFilesTab(tab)) return;
        navigationTouched = true;
        const current = get().current;
        if (current.route === 'recents' && current.tab === tab) { persist(current); return; }
        publish({ ...current, route: 'recents', tab, adminPage: 'dashboard', projectId: null, projectFilterId: null });
      },
      trashTab(tab) {
        const current = get().current;
        if (current.route !== 'trash' || (tab !== 'files' && tab !== 'projects')) return;
        navigationTouched = true;
        if (tab === current.trashTab) { persist(current); return; }
        publish({ ...current, trashTab: tab });
      },
      admin(adminPage) { if (isAdminPage(adminPage)) publish({ ...get().current, route: 'admin', adminPage, projectId: null, projectFilterId: null }); },
      project(value) {
        const projectId = routeId(value); if (!projectId) return;
        publish({ ...get().current, route: 'project', tab: 'recently-viewed', projectId, projectFilterId: projectId });
      },
      organization(value, tab) {
        const orgId = routeId(value); if (!orgId) return;
        publish({ ...get().current, route: 'org-admin', orgId, orgTab: isOrganizationTab(tab) ? tab : 'overview', projectId: null, projectFilterId: null });
      },
      organizationTab(tab) { if (get().current.orgId && isOrganizationTab(tab)) get().organization(get().current.orgId, tab); },
      clearProjectFilter(id) { const current = get().current; if (!id || current.projectFilterId === id) set({ current: { ...current, projectFilterId: null } }); },
      acceptHash(hash) {
        const next = parseFilesHash(hash), previous = get().current;
        // Remember the organization picker when navigating out of its resource.
        if (next.route !== 'org-admin') { next.orgId = previous.orgId; next.orgTab = previous.orgTab; }
        publish(next, true);
      },
    };
  });
}
