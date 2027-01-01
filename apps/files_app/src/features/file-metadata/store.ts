import type { FileOperationLease, FileOperationOptions } from './operations';
import { createStore } from 'zustand/vanilla';
import { validateFileTag, writeFileMetadata } from './api';
import type { FileMetadataAction, FileMetadataHost, MetadataFile, MetadataReadTicket } from './types';
interface RenameState { id: string; draft: string; busy: boolean; error: string; denied: boolean }
interface MetadataState {
  scope: string; revision: number; statuses: Record<string, { busy: boolean; error: string }>; rename: RenameState;
  reserve(ids: readonly string[], options?: FileOperationOptions): FileOperationLease | null;
  sync(): void; execute(action: FileMetadataAction, id: string, value?: string, silent?: boolean): Promise<boolean>;
  beginRename(id: string): void; editRename(value: string): void; cancelRename(): void; submitRename(): Promise<void>;
  captureRead(): MetadataReadTicket; acceptsRead(ticket: MetadataReadTicket): boolean; shouldRefreshRead(ticket: MetadataReadTicket): boolean; invalidateReads(): void;
}
export function createFileMetadataStore(host: FileMetadataHost) {
  type Task = { controller: AbortController; file: MetadataFile; action: FileMetadataAction | 'command'; group?: CommandTask };
  type CommandTask = { scope: string; files: MetadataFile[]; controller: AbortController; options: FileOperationOptions; release(): void; cancel(): void };
  const commands = new Set<CommandTask>();
  const tasks = new Map<string, Task>(); let dialog: Task | null = null, sequence = 0, renameVersion = 0;
  const emptyRename = { id: '', draft: '', busy: false, error: '', denied: false };
  const scopeKey = () => { const scope = host.scope(); return JSON.stringify([scope.identity, scope.workspaceId, scope.view]); };
  const allowed = (action: FileMetadataAction, role: string) => (action === 'star' ? ['owner', 'admin', 'editor', 'viewer'] : ['owner', 'admin', 'editor']).includes(role);
  return createStore<MetadataState>()((set, get) => {
    function retire(id: string, task: Task) {
      if (task.group) { task.group.cancel(); return; }
      task.controller.abort(); if (tasks.get(id) === task) tasks.delete(id);
      if (dialog === task) { dialog = null; host.cancelDialog(); }
    }
    function status(id: string, busy: boolean, error = '') { set({ statuses: { ...get().statuses, [id]: { busy, error } } }); host.changed(); }
    return {
      scope: '', revision: 0, statuses: {}, rename: emptyRename,
      reserve(ids, options = {}) {
        get().sync();
        const unique = [...new Set(ids)], files = unique.map(id => host.file(id));
        const scope = get().scope;
        if (!host.scope().identity || options.signal?.aborted || options.valid?.() === false || files.some(file => !file?.workspaceId)
          || unique.some(id => tasks.has(id)) || (options.workspaceId && [...tasks.values()].some(task => task.file.workspaceId === options.workspaceId))
          || [...commands].some(task => task.options.workspaceId && (task.options.workspaceId === options.workspaceId || files.some(file => file?.workspaceId === task.options.workspaceId)))) return null;
        const controller = new AbortController();
        const task: CommandTask = { scope, files: files as MetadataFile[], controller, options,
          release() {
            if (!commands.delete(task)) return;
            options.signal?.removeEventListener('abort', task.cancel);
            const statuses = { ...get().statuses };
            for (const file of task.files) if (tasks.get(file.id)?.group === task) {
              tasks.delete(file.id); if (get().scope === scope) statuses[file.id] = { busy: false, error: '' };
            }
            set({ statuses }); controller.abort(); host.changed();
          },
          cancel() { if (!commands.has(task)) return; task.release(); options.cancelled?.(); },
        };
        commands.add(task);
        const statuses = { ...get().statuses };
        for (const file of task.files) { tasks.set(file.id, { file: { ...file, tags: [...file.tags] }, controller, action: 'command', group: task }); statuses[file.id] = { busy: true, error: '' }; }
        options.signal?.addEventListener('abort', task.cancel, { once: true });
        set({ statuses }); host.changed();
        return { signal: controller.signal, current: () => { get().sync(); return commands.has(task) && !controller.signal.aborted && get().scope === scope; }, release: task.release };
      },
      sync() {
        const scope = scopeKey();
        if (scope !== get().scope) {
          renameVersion++; sequence++; set({ scope, revision: get().revision + 1, statuses: {}, rename: emptyRename });
          for (const [id, task] of tasks) retire(id, task);
          for (const task of commands) task.cancel(); return;
        }
        for (const task of commands) if (task.options.valid?.() === false) task.cancel();
        for (const [id, task] of tasks) {
          const file = host.file(id);
          if (!file || file.workspaceId !== task.file.workspaceId || file.role !== task.file.role) {
            retire(id, task); status(id, false, 'Your file permissions changed.');
          }
        }
        const rename = get().rename, file = rename.id && host.file(rename.id);
        if (rename.id && !file) { renameVersion++; set({ rename: emptyRename }); }
        else if (rename.id && (!file || !allowed('rename', file.role))) {
          renameVersion++; set({ rename: { ...rename, busy: false, denied: true, error: 'You no longer have permission to rename this file.' } });
        } else if (rename.denied) set({ rename: { ...rename, denied: false } });
      },
      invalidateReads() { set({ revision: get().revision + 1 }); },
      captureRead() { get().sync(); return { scope: get().scope, revision: get().revision, sequence: ++sequence }; },
      acceptsRead(ticket) { get().sync(); return ticket.scope === get().scope && ticket.revision === get().revision && ticket.sequence === sequence; },
      shouldRefreshRead(ticket) { get().sync(); return ticket.scope === get().scope && ticket.revision !== get().revision && ticket.sequence === sequence; },
      beginRename(id) {
        get().sync(); const file = host.file(id);
        if (!file || !allowed('rename', file.role) || tasks.has(id)) return;
        get().cancelRename(); renameVersion++; set({ rename: { id, draft: file.title, busy: false, error: '', denied: false } }); host.changed();
      },
      editRename(draft) { const rename = get().rename; if (!rename.busy && !rename.denied) set({ rename: { ...rename, draft, error: '' } }); },
      cancelRename() {
        const id = get().rename.id; if (!id) return;
        renameVersion++; set({ rename: emptyRename }); const task = tasks.get(id);
        if (task?.action === 'rename') { retire(id, task); status(id, false); }
        host.changed(); host.focus(id);
      },
      async submitRename() {
        get().sync(); const rename = get().rename, file = host.file(rename.id);
        if (!rename.id || rename.busy || !file || !allowed('rename', file.role)) return;
        const value = rename.draft.trim();
        if (!value) { set({ rename: { ...rename, error: "File name can't be empty" } }); return; }
        if (value === file.title) { get().cancelRename(); return; }
        const ticket = ++renameVersion; set({ rename: { ...rename, busy: true, error: '' } });
        const ok = await get().execute('rename', rename.id, value);
        if (ticket !== renameVersion || get().rename.id !== rename.id) return;
        if (ok) { set({ rename: emptyRename }); host.changed(); host.focus(rename.id); }
        else set({ rename: { ...get().rename, busy: false, error: get().statuses[rename.id]?.error || 'Could not rename file. Try again.' } });
      },
      async execute(action, id, value, silent = false) {
        get().sync(); const file = host.file(id), scope = get().scope;
        if (!file || !file.workspaceId || !host.scope().identity || tasks.has(id) || [...commands].some(task => task.options.workspaceId === file.workspaceId)) return false;
        if (!allowed(action, file.role)) { status(id, false, 'You no longer have permission to change this file.'); return false; }
        const task: Task = { controller: new AbortController(), file: { ...file, tags: [...file.tags] }, action }; tasks.set(id, task);
        const current = () => { get().sync(); return get().scope === scope && tasks.get(id) === task && !task.controller.signal.aborted; };
        try {
          let target: string | boolean = action === 'star' ? !host.starred(id) : value || '';
          if (action === 'tag-add' && value === undefined || action === 'tag-remove') {
            if (dialog) return false;
            dialog = task;
            const answer = action === 'tag-add' ? await host.promptTag(file) : await host.confirmRemoveTag(file, String(target));
            if (dialog === task) dialog = null;
            if (!current() || answer === null || answer === false) return false;
            if (action === 'tag-add') target = String(answer);
          }
          if (action.startsWith('tag-')) {
            target = validateFileTag(String(target));
            if (action === 'tag-add' ? host.file(id)!.tags.includes(target) : !host.file(id)!.tags.includes(target)) return true;
          }
          if (!current()) return false;
          status(id, true);
          const change = await writeFileMetadata((url, init) => { if (!current()) throw new DOMException('File context changed', 'AbortError'); return host.request(url, init); }, action, task.file, target, task.controller.signal);
          if (!current()) return false;
          get().invalidateReads(); host.commit(task.file, change);
          if (!silent) host.notify(action === 'rename' ? `Renamed to ${change.title}` : action === 'star' ? change.starred ? 'Added to sidebar' : 'Removed from sidebar' : action === 'tag-add' ? `Tagged "${change.addTag}"` : `Removed tag "${change.removeTag}"`);
          return true;
        } catch (error) {
          if (!current()) return false;
          const message = action === 'star' ? 'Could not update star' : `${action === 'rename' ? 'Rename failed. ' : ''}${error instanceof Error ? error.message : 'Could not update file. Try again.'}`;
          status(id, false, message); if (!silent) host.notify(message); return false;
        } finally {
          if (tasks.get(id) === task) { tasks.delete(id); task.controller.abort(); status(id, false, get().statuses[id]?.error || ''); }
          if (dialog === task) dialog = null;
        }
      },
    };
  });
}
