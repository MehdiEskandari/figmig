import { fileMetadataStore } from '../file-metadata/controller';
import { createDocumentCollectionStore } from './store';
import type { CollectionHost } from './types';
type Host = Omit<CollectionHost, 'captureRead' | 'acceptsRead' | 'shouldRefreshRead'>;
let host: Host | null = null;
export const documentCollectionStore = createDocumentCollectionStore({
  scope: () => host?.scope() || { identity: '', userId: '', workspaceId: '', route: '', tab: '', trashTab: '', projectId: '', projectFilter: '', organization: '', tag: '', query: '' },
  request: (url, init) => { if (!host) throw new Error('Files are not ready'); return host.request(url, init); },
  starred: id => host?.starred(id) || false,
  captureRead: () => fileMetadataStore.getState().captureRead(), acceptsRead: ticket => fileMetadataStore.getState().acceptsRead(ticket), shouldRefreshRead: ticket => fileMetadataStore.getState().shouldRefreshRead(ticket),
  cache: (...args) => host?.cache(...args) || Promise.resolve(),
  changed: () => host?.changed(), projectTrash: () => host?.projectTrash() || Promise.resolve(),
});
export function connectDocumentCollection(next: Host) { host = next; }
