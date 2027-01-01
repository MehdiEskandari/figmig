import { createStore } from 'zustand/vanilla';
import type { AdminLoadError } from '../admin/types';
import { RegistryAccessError, fetchRegistryPackages, fetchRegistryPlugins, installRegistryPlugin, manifestUrl, removeRegistryPlugin, updateRegistryPlugin } from './api';
import type { RegistryContext, RegistryHost, RegistryPackage, WorkspacePlugin } from './types';
interface Resource<T> { data: T[] | null; loading: boolean; error: AdminLoadError }
const empty = <T>(): Resource<T> => ({ data: null, loading: false, error: '' });
interface RegistryState {
  active: boolean; context: RegistryContext; packages: Resource<RegistryPackage>; plugins: Resource<WorkspacePlugin>;
  draft: string; mutation: string; mutationError: string;
  present(): void; leave(): void; load(): void; refresh(): void; setDraft(value: string): void;
  loadPackages(force?: boolean): Promise<void>; loadPlugins(force?: boolean): Promise<void>;
  install(): Promise<void>; toggle(id: string, enabled: boolean): Promise<void>; remove(id: string): Promise<void>;
}
export function createRegistryStore(host: RegistryHost) {
  let identity = '', generation = 0;
  const reads = new Map<string, AbortController>();
  let write: AbortController | null = null;
  return createStore<RegistryState>()((set, get) => {
    const stop = () => {
      generation++;
      for (const controller of reads.values()) controller.abort(); reads.clear();
      write?.abort(); write = null;
      if (get().mutation.startsWith('confirm:')) host.cancelConfirmation();
    };
    const valid = () => {
      if (identity === host.identity() && get().context.id === host.workspace().id) return true;
      stop(); set({ packages: { ...empty(), error: 'identity' }, plugins: { ...empty(), error: 'identity' }, draft: '', mutation: '', mutationError: '' }); return false;
    };
    const canManage = () => get().active && valid() && ['owner', 'admin'].includes(host.workspace().role) && get().plugins.data !== null && !get().mutation;
    async function read(key: 'packages' | 'plugins', force: boolean) {
      const state = get(), resource = state[key];
      if (!state.active || !state.context.id || !identity || !valid() || reads.has(key) || (key === 'plugins' && state.mutation) || (!force && (resource.data !== null || resource.error))) return;
      const controller = new AbortController(), ticket = generation, id = state.context.id;
      reads.set(key, controller); set({ [key]: { ...resource, loading: true, error: '' } });
      const current = () => ticket === generation && reads.get(key) === controller && get().active && valid();
      try {
        if (key === 'packages') { const data = await fetchRegistryPackages(host.request, id, controller.signal); if (current()) set({ packages: { data, loading: false, error: '' } }); }
        else { const data = await fetchRegistryPlugins(host.request, id, controller.signal); if (current()) set({ plugins: { data, loading: false, error: '' } }); }
      } catch (error) { if (current()) set({ [key]: { ...empty(), error: error instanceof RegistryAccessError ? 'no_access' : 'failed' } }); }
      finally { controller.abort(); if (reads.get(key) === controller) reads.delete(key); }
    }
    function begin(kind: string) {
      if (!canManage()) return null;
      reads.get('plugins')?.abort(); reads.delete('plugins');
      const controller = new AbortController(), ticket = generation, id = get().context.id; write = controller;
      set({ mutation: kind, mutationError: '', plugins: { ...get().plugins, loading: false } });
      return { id, signal: controller.signal, current: () => ticket === generation && write === controller && get().active && valid(), finish: () => { controller.abort(); if (write === controller) { write = null; set({ mutation: '' }); } } };
    }
    const failure = (error: unknown) => set({ mutationError: error instanceof Error ? error.message : 'Could not update plugins' });
    return {
      active: false, context: { id: '', role: '' }, packages: empty(), plugins: empty(), draft: '', mutation: '', mutationError: '',
      present() {
        const context = host.workspace(), nextIdentity = host.identity();
        if (context.id !== get().context.id || identity !== nextIdentity || get().plugins.error === 'identity' || !context.id || !nextIdentity) {
          const error: AdminLoadError = !context.id || !nextIdentity ? 'identity' : '';
          stop(); identity = nextIdentity; set({ packages: { ...empty(), error }, plugins: { ...empty(), error }, draft: '', mutation: '', mutationError: '' });
        }
        set({ active: true, context });
      },
      leave() {
        if (!get().active) return;
        const uncertainWrite = !!write && !get().mutation.startsWith('confirm:'); stop();
        set({ active: false, draft: '', mutation: '', mutationError: '', packages: { ...get().packages, loading: false }, plugins: uncertainWrite ? empty() : { ...get().plugins, loading: false } });
      },
      setDraft(value) { if (!get().mutation) set({ draft: value, mutationError: '' }); },
      load() { void get().loadPackages(); void get().loadPlugins(); },
      refresh() { void get().loadPackages(true); void get().loadPlugins(true); },
      loadPackages(force = false) { return read('packages', force); }, loadPlugins(force = false) { return read('plugins', force); },
      async install() {
        if (!canManage()) return;
        let url: string; try { url = manifestUrl(get().draft); } catch (error) { failure(error); return; }
        const request = begin('install'); if (!request) return;
        try { const row = await installRegistryPlugin(host.request, request.id, url, request.signal); if (request.current()) { set({ draft: '', plugins: { data: [row, ...(get().plugins.data || []).filter(item => item.id !== row.id)], loading: false, error: '' } }); host.notify('Plugin installed'); } }
        catch (error) { if (request.current()) failure(error); } finally { request.finish(); }
      },
      async toggle(id, enabled) {
        const row = get().plugins.data?.find(item => item.id === id); if (!row || row.enabled === enabled) return;
        const request = begin(`toggle:${id}`); if (!request) return;
        try { const updated = await updateRegistryPlugin(host.request, request.id, id, enabled, request.signal); if (request.current()) set({ plugins: { data: get().plugins.data!.map(item => item.id === id ? updated : item), loading: false, error: '' } }); }
        catch (error) { if (request.current()) failure(error); } finally { request.finish(); }
      },
      async remove(id) {
        const row = get().plugins.data?.find(item => item.id === id); if (!row) return;
        const request = begin(`confirm:${id}`); if (!request) return;
        try {
          if (!await host.confirmRemove(row.name) || !request.current()) return;
          if (!['owner', 'admin'].includes(host.workspace().role)) { failure(new Error('Admin access required')); return; }
          set({ mutation: `remove:${id}` }); await removeRegistryPlugin(host.request, request.id, id, request.signal);
          if (request.current()) { set({ plugins: { data: get().plugins.data!.filter(item => item.id !== id), loading: false, error: '' } }); host.notify('Plugin uninstalled'); }
        } catch (error) { if (request.current()) failure(error); } finally { request.finish(); }
      },
    };
  });
}
