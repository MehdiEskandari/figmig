import { createStore } from 'zustand/vanilla';
import { fetchOrganization, OrganizationAccessError } from './api';
import { isOrganizationTab, type OrganizationHost, type OrganizationResources, type OrganizationTab } from './types';

function emptyResources(): OrganizationResources { return { overview: { data: null, loading: false, error: '' }, workspaces: { data: null, loading: false, error: '' }, 'audit-log': { data: null, loading: false, error: '' } }; }
interface OrganizationState {
  route: { id: string; tab: OrganizationTab };
  name: string;
  active: boolean;
  resources: OrganizationResources;
  setRoute(id: string, tab?: unknown): void;
  present(name: string): void;
  load(tab?: OrganizationTab, force?: boolean): Promise<void>;
  leave(): void;
}
export function createOrganizationStore(host: OrganizationHost) {
  let generation = 0; let identity = ''; let scopeId = '';
  const pending = new Map<OrganizationTab, AbortController>();
  const abort = () => { generation++; pending.forEach(controller => controller.abort()); pending.clear(); };
  return createStore<OrganizationState>((set, get) => ({
    route: { id: '', tab: 'overview' }, name: 'Organization', active: false, resources: emptyResources(),
    setRoute(id, tab = 'overview') {
      if (!id) return;
      if (id !== get().route.id) { abort(); scopeId = ''; identity = ''; set({ resources: emptyResources(), name: 'Organization' }); }
      const nextTab = isOrganizationTab(tab) ? tab : 'overview';
      set({ route: { id, tab: nextTab }, resources: { ...get().resources, [nextTab]: { ...get().resources[nextTab], error: '' } } });
    },
    present(name) {
      const current = host.identity(); const { id } = get().route;
      if (current !== identity || id !== scopeId) { abort(); identity = current; scopeId = id; set({ resources: emptyResources() }); }
      set({ active: true, name: name || get().resources.overview.data?.organization_name || 'Organization' });
    },
    async load(tab = get().route.tab, force = false) {
      if (!get().active || !scopeId || !identity) return;
      if (host.identity() !== identity) {
        abort(); identity = ''; set({ name: 'Organization', resources: { ...emptyResources(), [tab]: { data: null, loading: false, error: 'identity' } } }); return;
      }
      if (pending.has(tab) || (get().resources[tab].data !== null && !force) || (get().resources[tab].error && !force)) return;
      const ticket = generation; const id = scopeId; const controller = new AbortController(); pending.set(tab, controller);
      set({ resources: { ...get().resources, [tab]: { ...get().resources[tab], loading: true, error: '' } } });
      const current = () => {
        if (ticket !== generation || !get().active || scopeId !== id) return false;
        if (host.identity() !== identity) {
          abort(); identity = ''; set({ name: 'Organization', resources: { ...emptyResources(), [get().route.tab]: { data: null, loading: false, error: 'identity' } } }); return false;
        }
        return true;
      };
      try {
        const data = await fetchOrganization(host.request, id, tab, controller.signal);
        if (current()) set({
          ...(get().name === 'Organization' && 'organization_name' in data ? { name: data.organization_name } : {}),
          resources: { ...get().resources, [tab]: { data, loading: false, error: '' } },
        });
      } catch (error) {
        if (current()) set({ resources: { ...get().resources, [tab]: { data: null, loading: false, error: error instanceof OrganizationAccessError ? 'no_access' : 'failed' } } });
      } finally { if (pending.get(tab) === controller) pending.delete(tab); }
    },
    leave() {
      if (!get().active) return;
      abort(); const resources = get().resources;
      set({ active: false, resources: { overview: { ...resources.overview, loading: false, error: '' }, workspaces: { ...resources.workspaces, loading: false, error: '' }, 'audit-log': { ...resources['audit-log'], loading: false, error: '' } } });
    },
  }));
}
