import type { SharingContext, SharingProject, SharingToken } from './types';
export const sameSharingScope = (a: SharingContext | null, b: SharingContext) => !!a && a.scopeKey === b.scopeKey && a.pageId === b.pageId && a.permissionKey === b.permissionKey && a.prototype === b.prototype && a.documentId === b.documentId && a.workspaceId === b.workspaceId;
export const canMoveIntoWorkspace = (role: string) => ['owner', 'admin', 'editor'].includes(role.toLowerCase());
export function visibleSharingProjects(projects: readonly SharingProject[], context: SharingContext | null, query: string, tab: string) {
  const value = query.trim().toLowerCase();
  return projects.filter(project => project.id !== context?.projectId && (!context?.prototype || tab !== 'starred' || project.starred) && (!value || project.name.toLowerCase().includes(value)));
}
export function sharingAudience(tokens: readonly SharingToken[]) {
  const active = tokens.filter(token => !token.revoked);
  return { audience: active.length ? 'anyone' as const : 'invited' as const, role: active.some(token => token.role === 'editor') ? 'editor' as const : 'viewer' as const };
}
export const validSharingEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
