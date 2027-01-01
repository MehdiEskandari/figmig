import { createStore } from 'zustand/vanilla';
import type { AdminLoadError } from '../admin/types';
import type { WorkspaceOverview } from '../admin/workspace-overview';
import { exportFilename, exportWorkspace, fetchWorkspaceSettings, overrideWorkspacePlan, PlanOverrideDisabledError, renameWorkspace, uploadWorkspaceLogo, WorkspaceSettingsAccessError } from './api';
import type { WorkspacePlan, WorkspaceProfile, WorkspaceSettingsHost } from './types';
type Action = 'rename' | 'export' | 'plan' | 'logo' | '';
interface State {
  active: boolean; profile: WorkspaceProfile; overview: WorkspaceOverview | null; loading: boolean; error: AdminLoadError;
  editingName: boolean; name: string; busy: Action; actionError: string; overrideEnabled: boolean;
  sync(): void; present(): void; leave(): void; invalidate(id: string): void; load(force?: boolean): Promise<void>;
  editName(): void; setName(name: string): void; cancelName(): void; saveName(): Promise<void>;
  exportData(): Promise<void>; setPlan(plan: WorkspacePlan): Promise<void>; uploadLogo(file: File, scope: string): Promise<void>; logoScope(): string;
}
export function createWorkspaceSettingsStore(host: WorkspaceSettingsHost) {
  let identity = '', route = '', generation = 0, stale = true, read: AbortController | null = null, mutation: AbortController | null = null;
  return createStore<State>()((set, get) => {
    const abortRead = () => { read?.abort(); read = null; };
    const abort = () => { generation++; abortRead(); mutation?.abort(); mutation = null; };
    const currentScope = () => JSON.stringify([host.identity(), host.workspace().id, host.route(), generation]);
    const valid = () => identity === host.identity() && get().profile.id === host.workspace().id && route === host.route();
    const deny = (error: AdminLoadError) => { abort(); stale = false; set({ overview: null, loading: false, error, busy: '', editingName: false, name: '', actionError: '' }); };
    async function run(action: Exclude<Action, ''>, work: (id: string, signal: AbortSignal) => Promise<void>) {
      if (!valid()) { deny('identity'); return; }
      if (get().busy || !get().profile.id || !identity) return;
      if (action !== 'logo' && (!get().active || !get().overview)) return;
      if (!['owner', 'admin'].includes(get().profile.your_role || '')) { host.notify('Admin access required'); return; }
      const id = get().profile.id, ticket = generation, controller = new AbortController(); mutation = controller;
      abortRead(); stale = true; set({ loading: false, busy: action, actionError: '' });
      let succeeded = false;
      try { await work(id, controller.signal); succeeded = !controller.signal.aborted && valid(); }
      catch (error) {
        if (ticket === generation && mutation === controller) {
          if (!valid()) deny('identity');
          else if (error instanceof WorkspaceSettingsAccessError) { deny('no_access'); host.notify('Admin access required'); }
          else { const message = error instanceof Error ? error.message : 'Could not update workspace'; set({ actionError: message, ...(error instanceof PlanOverrideDisabledError ? { overrideEnabled: false } : {}) }); if (!get().active) host.notify(message); }
        }
      } finally {
        if (mutation === controller) { mutation = null; controller.abort(); set({ busy: '' }); if (succeeded && action === 'plan' && get().active) void get().load(true); }
      }
    }
    function publish(profile: WorkspaceProfile, signal: AbortSignal, message: string) {
      if (signal.aborted) return;
      if (!valid()) { deny('identity'); return; }
      // The mutation response is authoritative; a stale overview read cannot repaint it.
      const overview = get().overview;
      set({ profile: { ...get().profile, ...profile }, editingName: false, name: '', overview: overview ? { ...overview, workspace_name: profile.name, billing: { ...overview.billing, plan: profile.plan, plan_label: overview.billing.plan === profile.plan ? overview.billing.plan_label : profile.plan.charAt(0).toUpperCase() + profile.plan.slice(1) } } : null });
      host.changed(profile); host.notify(message);
    }
    return {
      active: false, profile: { id: '', name: '', plan: '', logo_url: null }, overview: null, loading: false, error: '', editingName: false, name: '', busy: '', actionError: '', overrideEnabled: true,
      sync() {
        const profile = host.workspace(), account = host.identity(), nextRoute = host.route();
        if (profile.id !== get().profile.id || account !== identity) {
          abort(); identity = account; route = nextRoute; stale = true;
          set({ profile, overview: null, loading: false, error: '', editingName: false, name: '', busy: '', actionError: '' });
        } else if (nextRoute !== route) { abort(); route = nextRoute; stale = true; set({ loading: false, busy: '', actionError: '', editingName: false, name: '' }); }
        else set({ profile });
      },
      present() { get().sync(); set({ active: true }); },
      leave() { if (!get().active) return; abort(); stale = true; set({ active: false, loading: false, busy: '', actionError: '', editingName: false, name: '' }); },
      invalidate(id) { if (!id || id === get().profile.id) { abortRead(); stale = true; set({ overview: null, loading: false, error: '' }); if (get().active && !get().busy) void get().load(); } },
      async load(force = false) {
        const s = get(); if (!s.active || !s.profile.id || !identity || s.busy || read) return;
        if (!valid()) { deny('identity'); return; }
        if (!force && !stale && (s.overview || s.error)) return;
        stale = false; const ticket = generation, controller = new AbortController(), id = s.profile.id; read = controller; set({ loading: true, error: '' });
        try {
          const overview = await fetchWorkspaceSettings(host.request, id, controller.signal);
          if (read === controller && ticket === generation) { if (!valid()) deny('identity'); else set({ overview, loading: false }); }
        } catch (error) {
          if (read === controller && ticket === generation) { if (!valid()) deny('identity'); else if (error instanceof WorkspaceSettingsAccessError) deny('no_access'); else set({ overview: null, loading: false, error: 'failed' }); }
        } finally { controller.abort(); if (read === controller) read = null; }
      },
      editName() { if (get().overview && !get().busy && valid()) set({ editingName: true, name: get().overview!.workspace_name, actionError: '' }); },
      setName(name) { if (!get().busy && valid()) set({ name, actionError: '' }); },
      cancelName() { if (!get().busy) set({ editingName: false, name: '', actionError: '' }); },
      async saveName() {
        if (!get().editingName) return;
        const name = get().name.trim(); if (!name) { set({ actionError: 'Enter a workspace name' }); return; }
        if (name === get().overview?.workspace_name) { get().cancelName(); return; }
        await run('rename', async (id, signal) => publish(await renameWorkspace(host.request, id, name, signal), signal, 'Workspace renamed'));
      },
      async setPlan(plan) { if (!get().overrideEnabled) return; await run('plan', async (id, signal) => publish(await overrideWorkspacePlan(host.request, id, plan, signal), signal, `Plan switched to ${plan}`)); },
      async exportData() {
        await run('export', async (id, signal) => {
          const payload = await exportWorkspace(host.request, id, signal);
          if (signal.aborted) return;
          if (!valid()) { deny('identity'); return; }
          host.download(payload, exportFilename(payload)); host.notify('Workspace exported');
        });
      },
      logoScope() { get().sync(); return currentScope(); },
      async uploadLogo(file, scope) {
        get().sync(); if (scope !== currentScope()) return;
        await run('logo', async (id, signal) => publish(await uploadWorkspaceLogo(host.request, id, file, signal), signal, 'Team avatar updated'));
      },
    };
  });
}
