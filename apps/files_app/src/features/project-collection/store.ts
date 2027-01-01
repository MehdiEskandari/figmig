import { createStore } from 'zustand/vanilla';
import { fetchProjectCollection, parseProjectCollection, ProjectCollectionError } from './api';
import type { ProjectCollectionHost, ProjectCollectionRecord } from './types';
interface ProjectCollectionState {
  scope: string; trashActive: boolean; projects: readonly ProjectCollectionRecord[]; trash: readonly ProjectCollectionRecord[];
  loading: boolean; loaded: boolean; error: string; archiveLoading: boolean; archiveError: string; archivedFetched: boolean;
  trashLoading: boolean; trashError: string;
  sync(): void; refresh(): Promise<void>; archive(): Promise<void>; loadTrash(): Promise<void>;
  replace(projects: readonly ProjectCollectionRecord[]): void; replaceTrash(projects: readonly ProjectCollectionRecord[]): void;
  resetArchived(): void;
}
export function createProjectCollectionStore(host: ProjectCollectionHost) {
  type Mode = 'active' | 'archive' | 'trash';
  type Task = { controller: AbortController; promise: Promise<void>; archived: boolean };
  const tasks: Partial<Record<'active' | 'trash', Task>> = {};
  const key = () => { const scope = host.scope(); return JSON.stringify([scope.identity, scope.userId, scope.workspaceId]); };
  const cancel = (kind: 'active' | 'trash') => { const task = tasks[kind]; delete tasks[kind]; task?.controller.abort(); };
  return createStore<ProjectCollectionState>()((set, get) => {
    async function load(mode: Mode): Promise<void> {
      get().sync();
      const scope = { ...host.scope() }, scopeKey = get().scope, kind = mode === 'trash' ? 'trash' : 'active';
      if (!scope.identity || !scope.workspaceId || (kind === 'trash' && !scope.trashActive)) return;
      const archived = mode === 'archive' || (kind === 'active' && (get().archivedFetched || tasks.active?.archived === true));
      const pending = tasks[kind];
      if (pending) { if (pending.archived === archived) return pending.promise; cancel(kind); }
      const ticket = host.captureRead(kind), controller = new AbortController();
      const task: Task = { controller, archived, promise: Promise.resolve() }; tasks[kind] = task;
      const currentScope = () => key() === scopeKey && (kind !== 'trash' || host.scope().trashActive);
      const cacheCurrent = () => currentScope() && host.acceptsRead(ticket);
      const current = () => tasks[kind] === task && !controller.signal.aborted && cacheCurrent();
      if (kind === 'trash') { host.clearTrashFeedback(); set({ trashLoading: true, trashError: '' }); }
      else if (mode === 'archive') set({ archiveLoading: true, archiveError: '' });
      else set({ loading: true, error: '' });
      host.changed();
      task.promise = (async () => {
        try {
          if (kind === 'active' && !get().loaded && ticket.cache && scope.userId) {
            try {
              const cached = await host.readCache(scope.workspaceId, scope.userId, archived);
              if (!current()) return;
              if (cached != null) { const projects = parseProjectCollection(cached, scope.workspaceId); set({ projects }); host.changed(); }
            } catch { /* A rejected or old cache never substitutes for a network response. */ }
          }
          if (!current()) return;
          const fixture = kind === 'trash' ? host.trashFixture() : null;
          const projects = fixture || await fetchProjectCollection((url, init) => {
            if (!current()) throw new DOMException('Project collection replaced', 'AbortError');
            return host.request(url, init);
          }, scope.workspaceId, archived, kind === 'trash', controller.signal);
          if (!current()) return;
          if (kind === 'trash') set({ trash: projects, trashLoading: false, trashError: '' });
          else {
            set({ projects, loading: false, loaded: true, error: '', archiveLoading: false, archiveError: '', archivedFetched: archived });
            if (scope.userId) void host.writeCache(scope.workspaceId, scope.userId, archived, projects, cacheCurrent).catch(() => {});
          }
          host.changed();
        } catch (error) {
          if (!current()) return;
          const message = error instanceof Error ? error.message : 'Could not load projects. Try again.';
          const denied = error instanceof ProjectCollectionError && [401,403].includes(error.status);
          if (kind === 'trash') set({ trash: [], trashLoading: false, trashError: message });
          else if (denied) set({ projects: [], loaded: false, loading: false, archiveLoading: false, archivedFetched: false, error: message, archiveError: '' });
          else if (mode === 'archive') set({ archiveLoading: false, loading: false, archiveError: message });
          else set({ loading: false, error: message });
          host.changed();
        } finally {
          if (tasks[kind] !== task) return;
          delete tasks[kind];
          if (currentScope() && host.shouldRefreshRead(ticket)) void load(mode);
          else if (!currentScope()) { get().sync(); host.changed(); }
        }
      })();
      return task.promise;
    }
    return {
      scope: '', trashActive: false, projects: [], trash: [], loading: false, loaded: false, error: '', archiveLoading: false, archiveError: '', archivedFetched: false, trashLoading: false, trashError: '',
      sync() {
        const scope = key(), trashActive = host.scope().trashActive;
        if (scope !== get().scope) {
          cancel('active'); cancel('trash');
          set({ scope, trashActive, projects: [], trash: [], loading: false, loaded: false, error: '', archiveLoading: false, archiveError: '', archivedFetched: false, trashLoading: false, trashError: '' });
          host.resetUi();
        } else if (trashActive !== get().trashActive) { cancel('trash'); set({ trashActive, trash: [], trashLoading: false, trashError: '' }); }
      },
      refresh: () => load('active'), archive: () => load('archive'), loadTrash: () => load('trash'),
      replace(projects) { get().sync(); set({ projects: [...projects] }); },
      replaceTrash(trash) { get().sync(); set({ trash: [...trash] }); },
      resetArchived() { set({ archivedFetched: false }); },
    };
  });
}
