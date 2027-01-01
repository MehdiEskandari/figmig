import { createStore } from 'zustand/vanilla';
import { createActionProject, fetchMoveProjects, moveActionDocument, ProjectActionError } from './api';
import type { ActionProject, MoveDocument, ProjectActionKind, ProjectActionScope, ProjectActionsHost } from './types';
interface ProjectActionsState {
  kind: ProjectActionKind | null; scope: ProjectActionScope | null; document: MoveDocument | null;
  projects: ActionProject[] | null; query: string; selected: string | null | undefined; name: string; creating: boolean;
  loading: boolean; busy: boolean; error: string; limit: boolean; denied: boolean;
  present(kind: ProjectActionKind, document?: MoveDocument): void; close(reason?: 'dismiss' | 'scope' | 'complete'): void; sync(): void;
  load(): Promise<void>; setQuery(value: string): void; select(id: string | null): void; setName(value: string): void;
  beginCreate(): void; cancelCreate(): void; canWrite(): boolean; create(): Promise<void>; move(): Promise<void>;
}
export function createProjectActionsStore(host: ProjectActionsHost) {
  let generation = 0, pending: AbortController | null = null;
  const reset = { projects: null, query: '', selected: undefined, name: '', creating: false, loading: false, busy: false, error: '', limit: false, denied: false };
  return createStore<ProjectActionsState>()((set, get) => {
    function stop() { generation++; pending?.abort(); pending = null; }
    function valid() {
      const { kind, scope, document } = get(), now = host.scope(document?.id);
      if (!kind || !scope) return false;
      if (scope.workspaceId !== now.workspaceId || scope.identity !== now.identity || scope.route !== now.route) { get().close('scope'); return false; }
      return true;
    }
    function begin() { stop(); const controller = new AbortController(); pending = controller; return { generation, controller }; }
    function current(ticket: ReturnType<typeof begin>) { return generation === ticket.generation && pending === ticket.controller && !ticket.controller.signal.aborted && valid(); }
    function requestFor(ticket: ReturnType<typeof begin>): ProjectActionsHost['request'] {
      return (url, init) => { if (!current(ticket)) throw new DOMException('Dialog closed', 'AbortError'); return host.request(url, init); };
    }
    function finish(ticket: ReturnType<typeof begin>) { if (pending === ticket.controller) { pending = null; ticket.controller.abort(); } }
    function fail(error: unknown) {
      const denied = error instanceof ProjectActionError && error.status === 403;
      set({ busy: false, loading: false, error: error instanceof Error ? error.message : 'Something went wrong. Try again.', limit: error instanceof ProjectActionError && error.status === 402, denied,
        ...(denied ? { projects: null, selected: undefined } : {}) });
    }
    function writable() {
      if (!valid()) return false;
      get().sync();
      if (get().canWrite()) return true;
      set({ error: 'Editor access to the workspace and file is required.', busy: false }); return false;
    }
    async function moveWith(ticket: ReturnType<typeof begin>, projectId: string | null) {
      const s = get(); if (!s.document || !s.scope || !current(ticket) || !writable()) return;
      const lease = host.reserveDocument(s.document.id, ticket.controller.signal, () => current(ticket) && get().canWrite());
      if (!lease) throw new Error('Another change to this file is in progress. Try again when it finishes.');
      try {
        await moveActionDocument((url, init) => { if (!lease.current()) throw new DOMException('File context changed', 'AbortError'); return requestFor(ticket)(url, init); }, s.scope.workspaceId, s.document.id, projectId, lease.signal);
        if (!current(ticket) || !lease.current()) return;
        get().sync(); if (!current(ticket) || !get().canWrite()) return;
        const targetName = projectId ? get().projects?.find(row => row.id === projectId)?.name || 'project' : 'No project';
        host.invalidateFileReads(); lease.release();
        // Retire before the collection commit removes the source row.
        get().close('complete');
        host.moved(s.scope.workspaceId, s.document.id, projectId);
        host.notify(`Moved to ${targetName}`);
      } finally { lease.release(); }

    }
    return {
      kind: null, scope: null, document: null, ...reset,
      present(kind, document) {
        stop(); const scope = host.scope(document?.id);
        set({ ...reset, kind, scope, document: document ? { ...document } : null,
          error: !scope.workspaceId ? 'No workspace selected' : !scope.identity ? 'Sign in to continue' : '' });
      },
      close(reason = 'dismiss') { if (!get().kind) return; stop(); set({ ...reset, kind: null, scope: null, document: null }); host.closed(reason); },
      sync() {
        if (!valid()) return;
        const now = host.scope(get().document?.id), doc = get().document && host.document(get().document!.id);
        if (get().document && !doc) { get().close('scope'); return; }
        const changedRole = now.role !== get().scope!.role || doc?.role !== get().document?.role;
        if (changedRole) { stop(); set({ busy: false, loading: false }); }
        if (changedRole || now.name !== get().scope!.name || (doc && (doc.title !== get().document?.title || doc.projectId !== get().document?.projectId))) set({ scope: now, document: doc || null });
      },
      canWrite() {
        const s = get(); return !!s.scope?.workspaceId && !!s.scope.identity && !s.denied && ['owner','admin','editor'].includes(s.scope.role) && (!s.document || ['owner','admin','editor'].includes(s.document.role));
      },
      setQuery(query) { if (!get().busy) set({ query }); },
      select(selected) { if (!get().busy && (selected === null || get().projects?.some(row => row.id === selected))) set({ selected, error: '', limit: false }); },
      setName(name) { if (!get().busy) set({ name, error: '' }); },
      beginCreate() { if (writable() && !get().busy) set({ kind: get().kind === 'quota' ? 'create' : get().kind, creating: get().kind === 'move', error: '', limit: false }); },
      cancelCreate() { if (!get().busy) set({ creating: false, name: '', error: '', limit: false }); },
      async load() {
        const s = get(); if (s.kind !== 'move' || s.loading || s.busy || !valid() || !s.scope?.identity || !s.scope.workspaceId) return;
        const ticket = begin(); set({ loading: true, error: '' });
        try { const projects = await fetchMoveProjects(requestFor(ticket), s.scope.workspaceId, ticket.controller.signal); if (current(ticket)) set({ projects, loading: false, denied: false, selected: get().selected && !projects.some(row => row.id === get().selected) ? undefined : get().selected }); }
        catch (error) { if (current(ticket)) fail(error); }
        finally { finish(ticket); }
      },
      async create() {
        const s = get(); if (s.busy || (s.kind !== 'create' && !(s.kind === 'move' && s.creating)) || !writable()) return;
        if (!s.name.trim()) { set({ error: 'Enter a project name' }); return; }
        const ticket = begin(); set({ busy: true, loading: false, error: '', limit: false });
        try {
          const project = await createActionProject(requestFor(ticket), s.scope!.workspaceId, s.name, ticket.controller.signal);
          if (!current(ticket)) return;
          get().sync(); if (!current(ticket) || !get().canWrite()) return;
          set({ projects: [project, ...(get().projects || []).filter(row => row.id !== project.id)], selected: project.id, creating: false, name: '' });
          host.created(project);
          if (!current(ticket)) return;
          if (s.kind === 'move') await moveWith(ticket, project.id);
          else { host.notify(`Created “${project.name}”`); get().close('complete'); }
        } catch (error) { if (current(ticket)) fail(error); }
        finally { finish(ticket); }
      },
      async move() {
        const s = get(); if (s.kind !== 'move' || s.busy || s.loading || !s.document || s.selected === undefined || s.selected === s.document.projectId || !writable()) return;
        if (s.selected !== null && !s.projects?.some(row => row.id === s.selected)) return;
        const ticket = begin(); set({ busy: true, error: '', limit: false });
        try { await moveWith(ticket, s.selected); }
        catch (error) { if (current(ticket)) fail(error); }
        finally { finish(ticket); }
      },
    };
  });
}
