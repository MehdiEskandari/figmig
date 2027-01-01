import { isOrganizationTab, type OrganizationTab } from '../organization-admin/types';

export const filesRoutes = ['recents', 'all-projects', 'project', 'drafts', 'trash', 'admin', 'org-admin'] as const;
export const filesTabs = ['recently-viewed', 'shared-files', 'shared-projects'] as const;
export const adminPages = ['dashboard', 'people', 'billing', 'content', 'activity', 'npm-registry', 'settings'] as const;
export type FilesRoute = typeof filesRoutes[number];
export type FilesTab = typeof filesTabs[number];
export type AdminPage = typeof adminPages[number];
export interface NavigationSnapshot {
  route: FilesRoute;
  tab: FilesTab;
  trashTab: 'files' | 'projects';
  adminPage: AdminPage;
  projectId: string | null;
  projectFilterId: string | null;
  orgId: string;
  orgTab: OrganizationTab;
}
export const defaultNavigation = (): NavigationSnapshot => ({
  route: 'recents', tab: 'recently-viewed', trashTab: 'files', adminPage: 'dashboard',
  projectId: null, projectFilterId: null, orgId: '', orgTab: 'overview',
});
export const isFilesRoute = (value: unknown): value is FilesRoute => filesRoutes.some(route => route === value);
export const isFilesTab = (value: unknown): value is FilesTab => filesTabs.some(tab => tab === value);
export const isAdminPage = (value: unknown): value is AdminPage => adminPages.some(page => page === value);
export function routeId(value: unknown): string {
  return typeof value === 'string' && value.length <= 256 && value.trim() === value && !/[\u0000-\u001f\u007f/]/.test(value) ? value : '';
}
function decodeId(value = '') {
  try { return routeId(decodeURIComponent(value)); } catch { return ''; }
}
export function parseFilesHash(hash: string): NavigationSnapshot {
  const next = defaultNavigation();
  const [route, id, tab] = String(hash || '').replace(/^#/, '').split('/');
  if (route === 'admin') return { ...next, route, adminPage: isAdminPage(id) ? id : 'dashboard' };
  if (route === 'org-admin') {
    const orgId = decodeId(id);
    return orgId ? { ...next, route, orgId, orgTab: isOrganizationTab(tab) ? tab : 'overview' } : next;
  }
  if (route === 'project') {
    const projectId = decodeId(id);
    return { ...next, route: projectId ? 'project' : 'all-projects', projectId: projectId || null, projectFilterId: projectId || null };
  }
  if (route === 'trash') return { ...next, route, trashTab: id === 'projects' ? 'projects' : 'files' };
  if (route === 'all-projects' || route === 'drafts') return { ...next, route };
  if (isFilesTab(route)) return { ...next, tab: route };
  return next;
}
export function initialFilesNavigation(hash: string, savedRoute?: unknown): NavigationSnapshot {
  const parsed = parseFilesHash(hash);
  if (String(hash || '').replace(/^#/, '')) return parsed;
  // Routes that need a captured resource or explicit administrative intent are
  // never restored from a preference blob alone.
  return typeof savedRoute === 'string' && ['recents', 'all-projects', 'drafts', 'trash'].includes(savedRoute)
    ? { ...parsed, route: savedRoute as FilesRoute } : parsed;
}
export function filesHash(state: NavigationSnapshot): string {
  switch (state.route) {
    case 'admin': return `#admin/${state.adminPage}`;
    case 'org-admin': return state.orgId ? `#org-admin/${encodeURIComponent(state.orgId)}/${state.orgTab}` : '#recently-viewed';
    case 'project': return state.projectId ? `#project/${encodeURIComponent(state.projectId)}` : '#all-projects';
    case 'trash': return `#trash/${state.trashTab}`;
    case 'all-projects': return '#all-projects';
    case 'drafts': return '#drafts';
    default: return `#${state.tab}`;
  }
}
