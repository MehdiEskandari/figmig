import { createStore } from 'zustand/vanilla';
import { createWorkspace, leaveWorkspace } from './api';
import type { WorkspaceLifecycleHost, WorkspaceLifecycleKind, WorkspaceLifecycleScope, WorkspaceProfile } from './types';
interface WorkspaceLifecycleState {
  kind: WorkspaceLifecycleKind | null; scope: WorkspaceLifecycleScope | null; draft: string; busy: boolean; error: string;
  present(kind: WorkspaceLifecycleKind): Promise<WorkspaceProfile | null>;
  close(reason?: 'dismiss' | 'scope'): void; sync(): void; edit(value: string): void; submit(): Promise<void>;
}
export function createWorkspaceLifecycleStore(host: WorkspaceLifecycleHost) {
  let generation = 0, controller: AbortController | null = null, resolveResult: ((value: WorkspaceProfile | null) => void) | null = null;
  const key = (scope: WorkspaceLifecycleScope) => JSON.stringify([scope.identity, scope.workspaceId, scope.route]);
  const empty = { kind: null, scope: null, draft: '', busy: false, error: '' };
  return createStore<WorkspaceLifecycleState>()((set, get) => {
    function retire() { generation++; const pending = controller; controller = null; pending?.abort(); }
    function reset(reason: 'dismiss' | 'scope' | 'complete') {
      const resolve = resolveResult; resolveResult = null;
      set(empty); retire(); host.closed(reason); return resolve;
    }
    return {
      ...empty,
      present(kind) {
        if (get().kind) get().close();
        const scope = host.scope();
        if (!scope.identity || (kind === 'leave' && !scope.workspaceId)) return Promise.resolve(null);
        return new Promise(resolve => {
          resolveResult = resolve;
          set({ ...empty, kind, scope: { ...scope } });
        });
      },
      close(reason = 'dismiss') { if (get().kind) reset(reason)?.(null); },
      sync() {
        const state = get(); if (!state.kind || !state.scope) return;
        const scope = host.scope();
        if (key(scope) !== key(state.scope)) { get().close('scope'); return; }
        if (scope.role !== state.scope.role && state.kind === 'leave') { get().close('scope'); return; }
        if (scope.name !== state.scope.name) set({ scope: { ...scope } });
      },
      edit(draft) { if (!get().busy) set({ draft, error: '' }); },
      async submit() {
        get().sync();
        const { kind, scope, draft, busy } = get(); if (!kind || !scope || busy) return;
        if (kind === 'create' && !draft.trim()) { set({ error: 'Name is required' }); return; }
        if (kind === 'leave' && !['admin', 'editor', 'viewer'].includes(scope.role)) {
          set({ error: scope.role === 'owner' ? 'Transfer ownership before leaving this team.' : 'You are no longer a member of this team.' }); return;
        }
        const ticket = generation, pending = new AbortController(); controller = pending;
        const current = () => { get().sync(); return ticket === generation && controller === pending && !pending.signal.aborted; };
        set({ busy: true, error: '' });
        try {
          const workspace = kind === 'create' ? await createWorkspace(host.request, draft, pending.signal)
            : (await leaveWorkspace(host.request, scope.workspaceId, pending.signal), null);
          if (!current()) return;
          const resolve = reset('complete');
          if (workspace) host.created(workspace); else host.left(scope.workspaceId);
          host.notify(workspace ? `Created “${workspace.name}”` : `Left ${scope.name || 'team'}`);
          resolve?.(workspace);
        } catch (error) {
          if (current()) set({ busy: false, error: error instanceof Error ? error.message : 'Could not save this change. Try again.' });
        } finally { if (controller === pending) controller = null; }
      },
    };
  });
}
