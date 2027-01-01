import { createStore } from 'zustand/vanilla';
import { FileCommandError, writeFileCommand } from './api';
import type { CommandFile, FileCommand, FileCommandOptions, FileCommandsHost } from './types';
const editor = (role: string) => ['owner', 'admin', 'editor'].includes(role);
const confirmations = new Set<FileCommand>(['trash', 'purge', 'bulk-trash', 'bulk-purge', 'empty-trash']);
export function createFileCommandsStore(host: FileCommandsHost) {
  let dialog: symbol | null = null;
  return createStore<{ pending: number; error: string; execute(action: FileCommand, ids?: readonly string[], options?: FileCommandOptions): Promise<boolean> }>()((set, get) => ({
    pending: 0, error: '',
    async execute(action, ids = [], options = {}) {
      const scope = host.scope(), scopeKey = JSON.stringify(scope), unique = [...new Set(ids.filter(Boolean))];
      const files = unique.map(id => host.file(id));
      const fail = (message: string) => { set({ error: message }); host.notify(message); return false; };
      if (!scope.identity || !scope.workspaceId || files.some(file => !file)) return false;
      if (action !== 'empty-trash' && (!unique.length || unique.length > 200 || (!action.startsWith('bulk-') && unique.length !== 1))) return fail('Select between 1 and 200 different files.');
      const targets = (files as CommandFile[]).map(file => ({ ...file }));
      const role = host.workspaceRole(scope.workspaceId);
      const permitted = (file: CommandFile) => action === 'duplicate' ? ['owner', 'admin', 'editor', 'viewer'].includes(file.role) && editor(file.workspaceRole)
        : action === 'trash' || action === 'restore' || action === 'purge' || action === 'bulk-purge' ? file.role === 'owner' : editor(file.workspaceRole);
      if (action === 'empty-trash' ? !scope.trash || !editor(role) : !targets.every(permitted)) return fail(action.includes('purge') ? 'Only file owners can permanently delete' : 'You no longer have permission to change these files.');
      if ((action === 'restore' || action === 'purge' || action === 'bulk-restore' || action === 'bulk-purge') && !targets.every(file => file.trashed)) return false;
      if ((action === 'trash' || action === 'bulk-trash' || action === 'bulk-move') && targets.some(file => file.trashed)) return false;
      if (action === 'bulk-move' && (options.projectId === undefined || (options.projectId !== null && targets.some(file => host.projectWorkspace(options.projectId!) !== file.workspaceId)))) return fail('Choose a project in the same workspace as every selected file.');
      const token = Symbol(action);
      const valid = () => JSON.stringify(host.scope()) === scopeKey && (action !== 'empty-trash' || host.workspaceRole(scope.workspaceId) === role)
        && targets.every(file => { const now = host.file(file.id); return !!now && now.workspaceId === file.workspaceId && now.workspaceRole === file.workspaceRole && now.role === file.role && now.trashed === file.trashed && now.projectId === file.projectId; });
      const lease = host.reserve(unique, { workspaceId: action === 'empty-trash' ? scope.workspaceId : undefined, valid, cancelled() { if (dialog === token) { dialog = null; host.cancelConfirm(action); } } });
      if (!lease) return false;
      set({ pending: get().pending + 1, error: '' });
      try {
        if (confirmations.has(action)) {
          if (dialog) return false;
          dialog = token;
          const answer = await host.confirm(action, targets, scope.workspaceId, options.opener);
          if (dialog === token) dialog = null;
          if (!lease.current()) return false;
          if (!answer) { lease.release(); host.restoreFocus(options.opener, unique); return false; }
        }
        if (!lease.current()) return false;
        const result = await writeFileCommand((url, init) => { if (!lease.current()) throw new DOMException('File context changed', 'AbortError'); return host.request(url, init); }, action, targets, scope.workspaceId, options.projectId, lease.signal);
        if (!lease.current()) return false;
        host.invalidateReads(); lease.release();
        host.commit(action, targets, result, scope.workspaceId, options.projectId);
        const noun = `${result.count} file${result.count === 1 ? '' : 's'}`;
        host.notify(action === 'duplicate' ? `Duplicated "${targets[0]!.title}"` : action === 'trash' ? `Moved "${targets[0]!.title}" to trash` : action === 'restore' ? `Restored "${targets[0]!.title}"` : action === 'purge' ? `Deleted "${targets[0]!.title}" forever`
          : action === 'bulk-trash' ? `${noun} moved to trash` : action === 'bulk-restore' ? `${noun} restored` : action === 'bulk-move' ? `Moved ${noun}${options.projectId === null ? ' to drafts' : ''}` : `Permanently deleted ${noun}${result.skipped ? ` (${result.skipped} skipped)` : ''}`);
        return true;
      } catch (error) {
        if (!lease.current()) return false;
        if (error instanceof FileCommandError && error.unconfirmed) { host.invalidateReads(); lease.release(); host.commit(action, targets, { count: 0, skipped: 0, refresh: true }, scope.workspaceId, options.projectId); }
        const rejected = fail(error instanceof Error ? error.message : 'Could not update files. Try again.');
        if (action === 'duplicate' && error instanceof FileCommandError && error.status === 402) host.limit(targets[0]!.workspaceId, options.opener);
        return rejected;
      } finally {
        if (dialog === token) dialog = null;
        lease.release(); set({ pending: Math.max(0, get().pending - 1) });
      }
    },
  }));
}
