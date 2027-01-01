import { createFilesContextStore } from '../features/session/context-store';
import type { ContextHost, WorkspaceActivation } from '../features/session/context-store';
let store: ReturnType<typeof createFilesContextStore> | null = null;
let cleanup: (() => void) | null = null;
const empty = Object.freeze({ workspaces: Object.freeze([]), workspaceId: null, userId: null, publicShare: false });
export function connectFilesContext(host: ContextHost) {
  cleanup?.(); const next = createFilesContextStore(host); store = next;
  const onHide = (event: PageTransitionEvent) => { if (!event.persisted) dispose(); };
  const dispose = () => { next.getState().dispose(); window.removeEventListener('pagehide', onHide); if (store === next) { store = null; cleanup = null; } };
  window.addEventListener('pagehide', onHide); cleanup = dispose; installFilesContextAliases(); return dispose;
}
export const filesWorkspaceContext = () => store?.getState() || empty;
export const bootstrapFilesContext = () => store?.getState().bootstrap() || Promise.resolve(false);
export const activateFilesWorkspace = (id: string | null, reason?: WorkspaceActivation) => store?.getState().activate(id, reason) || Promise.resolve(false);
export const replaceFilesWorkspaces = (rows: unknown) => store?.getState().replaceWorkspaces(rows);
export const updateFilesWorkspace = (row: unknown) => store?.getState().updateWorkspace(row);
export const removeFilesWorkspace = (id: string) => store?.getState().removeWorkspace(id);
export const restoreFilesWorkspaceContext = (values: Parameters<ReturnType<ReturnType<typeof createFilesContextStore>['getState']>['restore']>[0]) => store?.getState().restore(values);
export const disposeFilesContext = () => cleanup?.();
function installFilesContextAliases() {
  const readers = { apiWorkspaces: () => filesWorkspaceContext().workspaces, apiWorkspaceId: () => filesWorkspaceContext().workspaceId,
    activeWorkspaceId: () => filesWorkspaceContext().workspaceId, currentUserId: () => filesWorkspaceContext().userId, publicShareFeatureEnabled: () => filesWorkspaceContext().publicShare };
  for (const [name, get] of Object.entries(readers)) Object.defineProperty(window, name, { configurable: true, get });
}
