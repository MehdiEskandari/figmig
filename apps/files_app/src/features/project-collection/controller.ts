import { projectCommandsStore } from '../project-commands/controller';
import { createProjectCollectionStore } from './store';
import type { ProjectCollectionHost } from './types';
type Host = Omit<ProjectCollectionHost, 'captureRead' | 'acceptsRead' | 'shouldRefreshRead'>;
let host: Host | null = null;
export const projectCollectionStore = createProjectCollectionStore({
  scope: () => host?.scope() || { identity: '', userId: '', workspaceId: '', trashActive: false },
  request: (url, init) => { if (!host) throw new Error('Projects are not ready'); return host.request(url, init); },
  captureRead: kind => projectCommandsStore.getState().captureRead(kind),
  acceptsRead: ticket => projectCommandsStore.getState().acceptsRead(ticket),
  shouldRefreshRead: ticket => projectCommandsStore.getState().shouldRefreshRead(ticket),
  readCache: (...args) => host?.readCache(...args) || Promise.resolve(null),
  writeCache: (...args) => host?.writeCache(...args) || Promise.resolve(),
  trashFixture: () => host?.trashFixture() || null,
  clearTrashFeedback: () => host?.clearTrashFeedback(),
  changed: () => host?.changed(), resetUi: () => host?.resetUi(),
});
export function connectProjectCollection(next: Host) { host = next; }
