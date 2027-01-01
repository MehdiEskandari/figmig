export { connectProjectCollection } from '../features/project-collection/controller';
export { parseProjectCollection } from '../features/project-collection/api';
import { projectCollectionStore } from '../features/project-collection/controller';
import type { ProjectCollectionRecord } from '../features/project-collection/types';
export function installProjectCollectionAliases() {
  const fields = { apiProjects: 'projects', trashedProjects: 'trash', trashProjectsLoading: 'trashLoading', trashProjectsError: 'trashError', archivedSectionHasBeenFetched: 'archivedFetched' } as const;
  for (const [name, field] of Object.entries(fields)) Object.defineProperty(window, name, { configurable: true, get: () => projectCollectionStore.getState()[field] });
}
export const syncProjectCollection = () => projectCollectionStore.getState().sync();
export const refreshProjectCollection = () => projectCollectionStore.getState().refresh();
export const loadProjectArchive = () => projectCollectionStore.getState().archive();
export const loadProjectTrash = () => projectCollectionStore.getState().loadTrash();
export const replaceProjectCollection = (rows: readonly ProjectCollectionRecord[]) => projectCollectionStore.getState().replace(rows);
export const replaceProjectTrash = (rows: readonly ProjectCollectionRecord[]) => projectCollectionStore.getState().replaceTrash(rows);
export const resetProjectArchive = () => projectCollectionStore.getState().resetArchived();
