import { createFileMetadataStore } from './store';
import type { FileMetadataHost } from './types';
let host: FileMetadataHost | null = null;
export const fileMetadataStore = createFileMetadataStore({
  scope: () => host?.scope() || { identity: '', workspaceId: '', view: '' }, file: id => host?.file(id) || null, starred: id => host?.starred(id) || false,
  request: (url, init) => { if (!host) throw new Error('Files are not ready'); return host.request(url, init); },
  promptTag: file => host?.promptTag(file) || Promise.resolve(null), confirmRemoveTag: (file, tag) => host?.confirmRemoveTag(file, tag) || Promise.resolve(false),
  cancelDialog: () => host?.cancelDialog(), commit: (file, change) => host?.commit(file, change), changed: () => host?.changed(), notify: message => host?.notify(message), focus: id => host?.focus(id),
});
export function connectFileMetadata(next: FileMetadataHost) { host = next; }
