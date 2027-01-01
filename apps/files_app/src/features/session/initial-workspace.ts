export type InitialWorkspace = { workspaceId: string | null; source: 'url' | 'preference' | 'first' | 'none' };

/** Resolve navigation intent only against memberships returned for the current session. */
export function resolveInitialWorkspace(search: string, allowedIds: readonly string[], savedId: unknown): InitialWorkspace {
  const ids = allowedIds.filter(id => typeof id === 'string' && id.length > 0);
  const requested = new URLSearchParams(search).getAll('workspace');
  if (requested.length === 1 && requested[0] && ids.includes(requested[0])) return { workspaceId: requested[0], source: 'url' };
  if (typeof savedId === 'string' && ids.includes(savedId)) return { workspaceId: savedId, source: 'preference' };
  return ids[0] ? { workspaceId: ids[0], source: 'first' } : { workspaceId: null, source: 'none' };
}
