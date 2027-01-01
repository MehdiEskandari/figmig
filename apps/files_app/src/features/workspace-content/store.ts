import { createStore } from 'zustand/vanilla';
import type { AdminLoadError } from '../admin/types';
import { ContentAccessError, fetchConnectedProjects, fetchDraftOwners } from './api';
import type { ContentHost, ContentTab, ContentSort, ContentSortKey, ContentRecord } from './types';
interface Resource { data: ContentRecord[] | null; loading: boolean; error: AdminLoadError }
const empty = (): Resource => ({ data: null, loading: false, error: '' });
const defaultSort = (): ContentSort => ({ key: 'activity', direction: 'descending' });
interface ContentState {
  active: boolean; context: { id: string; label: string }; tab: ContentTab;
  resources: Record<ContentTab, Resource>; queries: Record<ContentTab, string>; sorts: Record<ContentTab, ContentSort>;
  present(): void; leave(): void; selectTab(tab: ContentTab): void; setQuery(value: string): void; sortBy(key: ContentSortKey): void;
  load(force?: boolean): Promise<void>; refresh(): Promise<void>;
}
export function createContentStore(host: ContentHost) {
  let identity = '', generation = 0;
  const stale = new Set<ContentTab>(['drafts', 'projects']);
  const requests = new Map<ContentTab, AbortController>();
  return createStore<ContentState>()((set, get) => {
    const abort = () => { generation++; for (const controller of requests.values()) controller.abort(); requests.clear(); };
    const clearPrivate = (error: AdminLoadError) => {
      abort(); stale.clear(); set({ resources: { drafts: { ...empty(), error }, projects: { ...empty(), error } }, queries: { drafts: '', projects: '' } });
    };
    const valid = () => { if (identity === host.identity() && get().context.id === host.workspace().id) return true; clearPrivate('identity'); return false; };
    const resource = (tab: ContentTab, value: Resource) => set({ resources: { ...get().resources, [tab]: value } });
    return {
      active: false, context: { id: '', label: '' }, tab: 'drafts', resources: { drafts: empty(), projects: empty() }, queries: { drafts: '', projects: '' }, sorts: { drafts: defaultSort(), projects: defaultSort() },
      present() {
        const context = host.workspace(), nextIdentity = host.identity();
        if (context.id !== get().context.id || nextIdentity !== identity || get().resources.drafts.error === 'identity' || !context.id || !nextIdentity) {
          const error: AdminLoadError = !context.id || !nextIdentity ? 'identity' : '';
          abort(); identity = nextIdentity; stale.add('drafts'); stale.add('projects'); set({ tab: 'drafts', resources: { drafts: { ...empty(), error }, projects: { ...empty(), error } }, queries: { drafts: '', projects: '' }, sorts: { drafts: defaultSort(), projects: defaultSort() } });
        }
        set({ active: true, context });
      },
      leave() {
        if (!get().active) return;
        abort(); stale.add('drafts'); stale.add('projects'); set({ active: false, resources: { drafts: { ...get().resources.drafts, loading: false }, projects: { ...get().resources.projects, loading: false } } });
      },
      selectTab(tab) { if (!['drafts', 'projects'].includes(tab)) return; set({ tab }); if (get().active) void get().load(); },
      setQuery(value) { if (valid()) set({ queries: { ...get().queries, [get().tab]: value } }); },
      sortBy(key) {
        if (!['name','files','activity'].includes(key) || !valid()) return;
        const tab = get().tab, previous = get().sorts[tab];
        set({ sorts: { ...get().sorts, [tab]: { key, direction: previous.key === key ? previous.direction === 'ascending' ? 'descending' : 'ascending' : key === 'activity' ? 'descending' : 'ascending' } } });
      },
      refresh() { return get().load(true); },
      async load(force = false) {
        const s = get(), tab = s.tab, currentResource = s.resources[tab];
        if (!s.active || !s.context.id || !identity || !valid() || requests.has(tab)) return;
        force ||= stale.has(tab); stale.delete(tab);
        if (!force && (currentResource.data !== null || currentResource.error)) return;
        const id = s.context.id, ticket = generation, controller = new AbortController(); requests.set(tab, controller);
        const current = () => ticket === generation && requests.get(tab) === controller && get().active && valid();
        resource(tab, { ...currentResource, loading: true, error: '' });
        try {
          const data = tab === 'drafts' ? await fetchDraftOwners(host.request, id, controller.signal) : await fetchConnectedProjects(host.request, id, controller.signal);
          if (current()) resource(tab, { data, loading: false, error: '' });
        } catch (error) {
          if (current()) { if (error instanceof ContentAccessError) clearPrivate('no_access'); else resource(tab, { ...empty(), error: 'failed' }); }
        } finally { controller.abort(); if (requests.get(tab) === controller) requests.delete(tab); }
      },
    };
  });
}
