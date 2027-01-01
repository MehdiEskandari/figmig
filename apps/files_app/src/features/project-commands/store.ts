import { createStore } from 'zustand/vanilla';
import { patchProject, purgeProject, restoreProject, setProjectStar, trashProject } from './api';
import type { ProjectChange, ProjectCommand, ProjectCommandResult, ProjectCommandsHost, ProjectCommandStatus, ProjectReadTicket, ProjectRecord, ProjectScope } from './types';
export interface ProjectCommandOptions { change?: ProjectChange; archived?: boolean; confirm?: boolean; signal?: AbortSignal; opener?: HTMLElement; quiet?: boolean; onConfirmed?(): void }
interface ProjectCommandsState {
  scope: string; revision: number; statuses: Record<string, ProjectCommandStatus>;
  sync(): void; clearFeedback(): void; invalidateReads(): void;
  captureRead(resource: 'active' | 'trash'): ProjectReadTicket; acceptsRead(ticket: ProjectReadTicket): boolean; shouldRefreshRead(ticket: ProjectReadTicket): boolean;
  execute(action: ProjectCommand, id: string, options?: ProjectCommandOptions): Promise<ProjectCommandResult>;
}
export function createProjectCommandsStore(host: ProjectCommandsHost) {
  type Task = { controller: AbortController; scope: ProjectScope; trash: boolean };
  const pending = new Map<string, Task>(), sequences = { active: 0, trash: 0 };
  let dialog: Task | null = null, scopeRevision = 0;
  const key = (scope: ProjectScope) => JSON.stringify([scope.workspaceId, scope.identity]);
  const emptyStatus = { busy: '' as const, error: '' };
  return createStore<ProjectCommandsState>()((set, get) => {
    function retire(id: string, task: Task) {
      task.controller.abort(); if (pending.get(id) === task) pending.delete(id);
      if (dialog === task) { dialog = null; host.cancelDialog(); }
    }
    function status(id: string, value: ProjectCommandStatus) { set({ statuses: { ...get().statuses, [id]: value } }); host.changed(); }
    function allowed(action: ProjectCommand, role: string) { return (['trash','restore','purge'].includes(action) ? ['owner','admin'] : action === 'star' ? ['owner','admin','editor','viewer'] : ['owner','admin','editor']).includes(role); }
    return {
      scope: '', revision: 0, statuses: {},
      sync() {
        const scope = key(host.scope());
        if (scope !== get().scope) {
          const hadScope = !!get().scope;
          for (const [id, task] of pending) retire(id, task);
          sequences.active++; sequences.trash++;
          scopeRevision = get().revision + 1; set({ scope, statuses: {}, revision: scopeRevision }); if (hadScope) host.scopeChanged?.(); return;
        }
        let changed = false;
        for (const [id, task] of pending) {
          if (host.scope(task.trash).role !== task.scope.role) {
            retire(id, task); changed = true; set({ statuses: { ...get().statuses, [id]: { busy: '', error: 'Your project permissions changed. Try again.' } } });
          }
        }
        if (changed) host.changed();
      },
      clearFeedback() { set({ statuses: Object.fromEntries(Object.entries(get().statuses).filter(([id]) => pending.has(id))) }); },
      invalidateReads() { set({ revision: get().revision + 1 }); },
      captureRead(resource) { get().sync(); return { resource, scope: get().scope, revision: get().revision, sequence: ++sequences[resource], cache: get().revision === scopeRevision }; },
      acceptsRead(ticket) { get().sync(); return ticket.scope === get().scope && ticket.revision === get().revision && ticket.sequence === sequences[ticket.resource]; },
      shouldRefreshRead(ticket) { get().sync(); return ticket.scope === get().scope && ticket.sequence === sequences[ticket.resource] && ticket.revision !== get().revision; },
      async execute(action, id, options = {}) {
        get().sync();
        const inTrash = action === 'restore' || action === 'purge', project = host.project(id, inTrash), scope = host.scope(inTrash);
        const rejected = (error: string, cancelled = false): ProjectCommandResult => ({ ok: false, error, cancelled });
        if (options.signal?.aborted) return rejected('', true);
        if (pending.has(id)) return rejected('A change to this project is already in progress.');
        if (!project || project.workspace_id !== scope.workspaceId || !scope.workspaceId || !scope.identity) return rejected('This project is no longer available.', true);
        if (!allowed(action, scope.role)) {
          const error = ['trash','restore','purge'].includes(action) ? 'Workspace admin permission is required to change this project.' : 'You no longer have permission to edit this project.';
          status(id, { busy: '', error }); if (!options.quiet) host.notify(error); return rejected(error);
        }
        const task: Task = { controller: new AbortController(), scope, trash: inTrash };
        pending.set(id, task);
        const abort = () => { retire(id, task); if (get().scope === key(scope)) status(id, emptyStatus); };
        options.signal?.addEventListener('abort', abort, { once: true });
        const current = () => {
          get().sync();
          return pending.get(id) === task && !task.controller.signal.aborted && key(host.scope(inTrash)) === key(scope) && allowed(action, host.scope(inTrash).role);
        };
        const request: ProjectCommandsHost['request'] = (url, init) => {
          if (!current()) throw new DOMException('Project context changed', 'AbortError');
          return host.request(url, init);
        };
        try {
          let change = options.change;
          if (action === 'rename' || ((action === 'trash' || action === 'purge') && options.confirm !== false)) {
            if (dialog) return rejected('Finish the open project dialog first.', true);
            dialog = task;
            const answer = action === 'rename' ? await host.promptName(project) : await host.confirm(project, action === 'purge', options.opener);
            if (dialog === task) dialog = null;
            if (!current() || answer === null || answer === false) return rejected('', true);
            if (action === 'rename') { const name = String(answer).trim(); if (!name || name === project.name) return { ok: true, project }; change = { name }; }
          }
          if (!current()) return rejected('', true);
          if (action === 'archive') {
            if (typeof options.archived !== 'boolean') return rejected('Choose an archive state.');
            if (project.archived === options.archived) return { ok: true, project };
            change = { archived: options.archived };
          }
          status(id, { busy: action, error: '' });
          let updated: ProjectRecord | undefined, starred: boolean | undefined;
          if (action === 'star') { starred = !host.starred(id); await setProjectStar(request, id, starred, task.controller.signal); }
          else if (action === 'rename' || action === 'update' || action === 'archive') {
            if (!change) throw new Error('Choose a project change.');
            updated = await patchProject(request, project, change, task.controller.signal);
          } else if (action === 'trash') await trashProject(request, id, task.controller.signal);
          else if (action === 'restore') updated = project.synthetic ? { ...project, deleted_at: null } : await restoreProject(request, project, task.controller.signal);
          else if (action === 'purge' && !project.synthetic) await purgeProject(request, id, task.controller.signal);
          if (!current()) return rejected('', true);
          if (action !== 'star') get().invalidateReads();
          options.onConfirmed?.();
          host.commit(action, project, updated, starred);
          if (!options.quiet) host.notify(action === 'star' ? starred ? 'Added to sidebar' : 'Removed from sidebar'
            : action === 'archive' ? options.archived ? 'Project archived' : 'Project restored'
            : action === 'restore' ? `Restored "${project.name}"` : action === 'purge' ? `Permanently deleted "${project.name}"`
            : action === 'trash' ? `Moved "${project.name}" to trash` : change && 'name' in change ? `Renamed to ${updated!.name}` : 'Description saved');
          return { ok: true, ...(updated ? { project: updated } : {}) };
        } catch (error) {
          if (!current()) return rejected('', true);
          const message = action === 'star' ? 'Could not update star' : `${action === 'rename' ? 'Rename failed. ' : ''}${error instanceof Error ? error.message : 'Could not update project. Try again.'}`;
          status(id, { busy: '', error: message }); if (!options.quiet) host.notify(message); return rejected(message);
        } finally {
          options.signal?.removeEventListener('abort', abort);
          if (pending.get(id) === task) { pending.delete(id); task.controller.abort(); status(id, { busy: '', error: get().statuses[id]?.error || '' }); }
          if (dialog === task) dialog = null;
        }
      },
    };
  });
}
