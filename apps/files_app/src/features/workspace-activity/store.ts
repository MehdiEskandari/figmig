import { createStore } from 'zustand/vanilla';
import { parseAuditEntries } from '../admin/response';
import type { AdminAuditEntry, AdminLoadError, AdminReadHost } from '../admin/types';

export const activityFilters = [
  { id: '', label: 'All' }, { id: 'member', label: 'Members' }, { id: 'document', label: 'Documents' },
  { id: 'share', label: 'Share' }, { id: 'workspace', label: 'Workspace' },
] as const;
export type ActivityFilter = typeof activityFilters[number]['id'];
export function filterActivity(entries: AdminAuditEntry[], filter: ActivityFilter) {
  return filter ? entries.filter(entry => entry.action.startsWith(`${filter}.`)) : entries;
}
export interface ActivityHost extends AdminReadHost { workspace(): string }
interface ActivityState {
  workspaceId: string; active: boolean; filter: ActivityFilter;
  entries: AdminAuditEntry[] | null; loading: boolean; error: AdminLoadError;
  present(): void; leave(): void; setFilter(value: unknown): void; load(force?: boolean): Promise<void>;
}
export function createActivityStore(host: ActivityHost) {
  let generation = 0; let identity = ''; let pending: AbortController | null = null;
  const abort = () => { generation++; pending?.abort(); pending = null; };
  return createStore<ActivityState>((set, get) => ({
    workspaceId: '', active: false, filter: '', entries: null, loading: false, error: '',
    present() {
      const workspaceId = host.workspace(), currentIdentity = host.identity();
      if (workspaceId !== get().workspaceId || currentIdentity !== identity || !workspaceId || !currentIdentity) {
        abort(); identity = currentIdentity; set({ workspaceId, entries: null, loading: false, error: !workspaceId || !currentIdentity ? 'identity' : '' });
      }
      set({ active: true });
    },
    setFilter(value) {
      const filter = activityFilters.find(item => item.id === value);
      if (filter) set({ filter: filter.id });
    },
    async load(force = false) {
      const { workspaceId, active, entries, error } = get();
      if (!active || !workspaceId || !identity) return;
      if (host.identity() !== identity || host.workspace() !== workspaceId) {
        abort(); set({ entries: null, loading: false, error: 'identity' }); return;
      }
      if (pending || (!force && (entries !== null || error))) return;
      const ticket = generation, controller = new AbortController(); pending = controller;
      const current = () => {
        if (generation !== ticket || !get().active) return false;
        if (host.identity() !== identity || host.workspace() !== workspaceId) {
          abort(); set({ entries: null, loading: false, error: 'identity' }); return false;
        }
        return true;
      };
      if (!current()) return;
      set({ loading: true, error: '' });
      try {
        const response = await host.request(`/v1/workspaces/${encodeURIComponent(workspaceId)}/admin/audit-log`, { method: 'GET', signal: controller.signal });
        if (!current()) return;
        if (response.status === 403 || response.status === 404) { set({ entries: null, loading: false, error: 'no_access' }); return; }
        if (!response.ok) throw new Error('Activity unavailable');
        const next = parseAuditEntries(await response.json());
        if (current()) set({ entries: next, loading: false, error: '' });
      } catch {
        if (current()) set({ entries: null, loading: false, error: 'failed' });
      } finally { if (pending === controller) pending = null; }
    },
    leave() {
      if (!get().active) return;
      abort(); set({ active: false, loading: false, error: '' });
    },
  }));
}
