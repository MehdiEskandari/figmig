import { fileMetadataStore } from '../features/file-metadata/controller';
import { createFileCommandsStore } from '../features/file-commands/store';
import type { FileCommand, FileCommandOptions, FileCommandsHost } from '../features/file-commands/types';
type Host = Omit<FileCommandsHost, 'reserve' | 'invalidateReads'>;
let host: Host | null = null;
const store = createFileCommandsStore({
  scope: () => host?.scope() || { identity: '', workspaceId: '', view: '', trash: false },
  file: id => host?.file(id) || null, workspaceRole: id => host?.workspaceRole(id) || '', projectWorkspace: id => host?.projectWorkspace(id) || null,
  request: (url, init) => { if (!host) throw new Error('Files are not ready'); return host.request(url, init); },
  reserve: (ids, options) => fileMetadataStore.getState().reserve(ids, options), invalidateReads: () => fileMetadataStore.getState().invalidateReads(),
  confirm: (action, files, workspaceId, opener) => host?.confirm(action, files, workspaceId, opener) || Promise.resolve(false), cancelConfirm: action => host?.cancelConfirm(action),
  limit: (workspaceId, opener) => host?.limit(workspaceId, opener),
  restoreFocus: (opener, ids) => host?.restoreFocus(opener, ids),
  commit: (...args) => host?.commit(...args), notify: message => host?.notify(message),
});
export function connectFileCommands(next: Host) { host = next; }
export function runFileCommand(action: FileCommand, ids: readonly string[] = [], options?: FileCommandOptions) { return store.getState().execute(action, ids, options); }
