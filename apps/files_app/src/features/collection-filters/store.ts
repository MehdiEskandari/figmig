import { createStore } from 'zustand/vanilla';
import { filterMenuModel, initialFilterValues, isFileKind, isFilterKey, menuConfig, normalizeRouteSort, preferenceRecord, type FilterValues, type OrganizationOption } from './policy';
import type { FloatingMenuModel } from '../menus/floating-menu-store';

export interface FilterScope { identity: string; workspaceId: string }
export interface TagOption { readonly tag: string; readonly doc_count: number }
export interface TagsSnapshot { readonly workspaceId: string | null; readonly loading: boolean; readonly loaded: boolean; readonly list: readonly TagOption[] }
export interface CollectionFiltersHost {
  scope(): FilterScope; route(): string;
  request(url: string, init: RequestInit): Promise<Response>;
  persist(key: string, value: string | null): void;
  changed(effect: 'documents' | 'local' | 'labels'): void;
  catalogChanged(kind: 'tags' | 'organizations'): void;
  dismiss(): void;
}
interface FiltersState {
  values: FilterValues; searchResetRevision: number; organizations: readonly OrganizationOption[]; tags: TagsSnapshot;
  initialize(prefs: unknown, community?: boolean): void;
  hydrate(prefs: unknown): void;
  syncScope(): void;
  select(kind: unknown, value: unknown): void;
  selectTag(value: unknown): void;
  selectSearchType(value: unknown): void;
  scheduleQuery(value: unknown): void;
  cancelQuery(): void;
  resetWorkspace(): void;
  invalidateTags(): void;
  loadTags(): Promise<void>;
  refreshOrganizations(): Promise<void>;
  replaceOrganizations(rows: unknown): void;
  menu(kind: string): FloatingMenuModel | null;
  dispose(): void;
}
const emptyTags = (): TagsSnapshot => Object.freeze({ workspaceId: null, loading: false, loaded: false, list: Object.freeze([]) });
const sameScope = (a: FilterScope, b: FilterScope) => a.identity === b.identity && a.workspaceId === b.workspaceId;
export function createCollectionFiltersStore(host: CollectionFiltersHost) {
  let scope: FilterScope | null = null, community = false;
  let tagsRequest: AbortController | null = null, orgRequest: AbortController | null = null;
  let tagsRevision = 0, orgRevision = 0, queryRevision = 0;
  let queryTimer: ReturnType<typeof setTimeout> | undefined;
  const touched = new Set<string>();
  return createStore<FiltersState>()((set, get) => {
    const updateValues = (patch: Partial<FilterValues>) => set(state => ({ values: { ...state.values, ...patch } }));
    function cancelQuery() {
      queryRevision++; if (queryTimer !== undefined) clearTimeout(queryTimer); queryTimer = undefined;
    }
    function cancelTags() { tagsRevision++; tagsRequest?.abort(); tagsRequest = null; }
    function cancelOrganizations() { orgRevision++; orgRequest?.abort(); orgRequest = null; }
    function persist(key: string, value: string | null) { touched.add(key); host.persist(key, value); }
    function patchLabel(key: keyof FilterValues['labels'], label: string) { updateValues({ labels: Object.freeze({ ...get().values.labels, [key]: label }) }); }
    function syncScope() {
      const next = host.scope(); if (scope && sameScope(scope, next)) return;
      cancelQuery(); cancelTags();
      const identityChanged = scope !== null && scope.identity !== next.identity;
      if (identityChanged) {
        cancelOrganizations();
        touched.clear();
        set({ values: initialFilterValues({}), organizations: Object.freeze([]) });
      } else if (scope) updateValues({ tag: '' });
      scope = { ...next }; set({ tags: emptyTags(), searchResetRevision: get().searchResetRevision + 1 });
    }
    function publishOrganizations(raw: unknown) {
      // Once the catalog is known, only actual organization ids remain available.
      community = false;
      const organizations = Array.isArray(raw) ? raw.flatMap(row => {
        const record = preferenceRecord(row); return typeof record.id === 'string' && record.id && typeof record.name === 'string' ? [Object.freeze({ id: record.id, name: record.name })] : [];
      }) : [];
      set({ organizations: Object.freeze(organizations) });
      const active = organizations.find(org => org.id === get().values.organization);
      if (get().values.organization && !active) { updateValues({ organization: null }); persist('orgFilterId', null); }
      patchLabel('organizations', active?.name || 'All organizations');
    }
    return {
      values: initialFilterValues({}), searchResetRevision: 0, organizations: Object.freeze([]), tags: emptyTags(),
      initialize(prefs, allowCommunity = false) { get().dispose(); scope = null; community = allowCommunity; touched.clear(); set({ values: initialFilterValues(prefs), organizations: Object.freeze([]), tags: emptyTags(), searchResetRevision: get().searchResetRevision + 1 }); },
      hydrate(prefs) {
        syncScope();
        const normalized = initialFilterValues(prefs), current = get().values;
        const labels = { ...current.labels };
        for (const key of ['sharedWith', 'audience', 'sort', 'sharedDate', 'order'] as const) if (!touched.has(key)) labels[key] = normalized.labels[key];
        const data = preferenceRecord(prefs);
        updateValues({ labels: Object.freeze(labels),
          projectSort: normalizeRouteSort(touched.has('projectSort') ? current.projectSort.sort : data.projectSort, touched.has('projectOrder') ? current.projectSort.order : data.projectOrder),
          draftsSort: normalizeRouteSort(touched.has('draftsSort') ? current.draftsSort.sort : data.draftsSort, touched.has('draftsOrder') ? current.draftsSort.order : data.draftsOrder, true),
          organization: touched.has('orgFilterId') ? current.organization : normalized.organization });
      },
      syncScope, cancelQuery,
      select(kind, value) {
        if (!isFilterKey(kind) || typeof value !== 'string') return;
        syncScope();
        const route = host.route(), values = get().values;
        const config = menuConfig(kind === 'order' ? 'sort' : kind, route, values, get().organizations, community);
        const options = config?.kind === 'listbox' ? config.options : config?.groups.find(group => group.stateKey === kind)?.options;
        const match = options?.find(option => option.value === value);
        if (!match) { host.dismiss(); return; }
        if ((route === 'all-projects' || route === 'drafts') && (kind === 'sort' || kind === 'order')) {
          const key = route === 'drafts' ? 'draftsSort' : 'projectSort', prefix = route === 'drafts' ? 'drafts' : 'project';
          const next = normalizeRouteSort(kind === 'sort' ? match.label : values[key].sort, kind === 'order' ? match.label : values[key].order, route === 'drafts');
          updateValues({ [key]: next });
          if (kind === 'sort') persist(`${prefix}Sort`, next.sort);
          persist(`${prefix}Order`, next.order); host.changed('local');
        } else {
          patchLabel(kind, match.label);
          if (kind !== 'files') persist(kind, match.label);
          if (kind === 'organizations') {
            updateValues({ organization: value === 'all-organizations' ? null : value });
            persist('orgFilterId', get().values.organization); host.changed('documents');
          } else if (kind === 'files' && isFileKind(value)) {
            updateValues({ kind: value }); host.changed('local');
          } else host.changed(kind === 'sort' || kind === 'order' ? 'local' : 'labels');
        }
        host.dismiss();
      },
      selectTag(value) {
        if (typeof value !== 'string') return;
        syncScope();
        if (value !== get().values.tag) { updateValues({ tag: value }); host.changed('documents'); }
        host.dismiss();
      },
      selectSearchType(value) {
        if (!isFileKind(value)) return;
        syncScope(); cancelQuery();
        const hadQuery = !!get().values.query;
        const config = menuConfig('files', host.route(), get().values, get().organizations)!;
        const label = config.kind === 'listbox' ? config.options.find(option => option.value === value)?.label || 'All files' : 'All files';
        updateValues({ kind: value, query: '', labels: Object.freeze({ ...get().values.labels, files: label }) });
        host.changed(hadQuery ? 'documents' : 'local');
      },
      scheduleQuery(value) {
        if (typeof value !== 'string') return;
        syncScope(); cancelQuery();
        const captured = { ...host.scope() }, revision = queryRevision;
        queryTimer = setTimeout(() => {
          queryTimer = undefined;
          if (revision !== queryRevision || !sameScope(captured, host.scope())) return;
          if (value === get().values.query) return;
          updateValues({ query: value }); host.changed('documents');
        }, 250);
      },
      resetWorkspace() { syncScope(); cancelTags(); updateValues({ tag: '' }); set({ tags: emptyTags() }); },
      invalidateTags() { syncScope(); cancelTags(); set({ tags: emptyTags() }); host.catalogChanged('tags'); },
      async loadTags() {
        syncScope(); const captured = { ...host.scope() };
        if (!captured.workspaceId || get().tags.loading) return;
        cancelTags(); const controller = new AbortController(), revision = tagsRevision; tagsRequest = controller;
        set({ tags: Object.freeze({ workspaceId: captured.workspaceId, loading: true, loaded: false, list: Object.freeze([]) }) }); host.catalogChanged('tags');
        const current = () => revision === tagsRevision && !controller.signal.aborted && sameScope(captured, host.scope());
        try {
          const response = await host.request(`/v1/workspaces/${encodeURIComponent(captured.workspaceId)}/tags`, { signal: controller.signal });
          if (!response.ok) throw new Error(`workspace-tags ${response.status}`);
          const data: unknown = await response.json(); if (!current()) return;
          const raw = preferenceRecord(data).tags;
          const list = Array.isArray(raw) ? raw.flatMap(row => {
            const record = preferenceRecord(row); return typeof record.tag === 'string' && record.tag ? [Object.freeze({ tag: record.tag, doc_count: typeof record.doc_count === 'number' && Number.isFinite(record.doc_count) ? record.doc_count : 0 })] : [];
          }) : [];
          set({ tags: Object.freeze({ workspaceId: captured.workspaceId, loading: false, loaded: true, list: Object.freeze(list) }) });
        } catch {
          if (!current()) return;
          set({ tags: Object.freeze({ workspaceId: captured.workspaceId, loading: false, loaded: true, list: Object.freeze([]) }) });
        }
        if (current()) { tagsRequest = null; host.catalogChanged('tags'); }
      },
      async refreshOrganizations() {
        syncScope(); cancelOrganizations(); const controller = new AbortController(), revision = orgRevision, identity = host.scope().identity; orgRequest = controller;
        const current = () => revision === orgRevision && !controller.signal.aborted && identity === host.scope().identity;
        try {
          const response = await host.request('/v1/organizations', { signal: controller.signal });
          if (!response.ok) throw new Error(`organizations ${response.status}`);
          const data: unknown = await response.json(); if (!current()) return;
          publishOrganizations(preferenceRecord(data).organizations);
        } catch { if (!current()) return; set({ organizations: Object.freeze([]) }); }
        if (current()) { orgRequest = null; host.catalogChanged('organizations'); }
      },
      replaceOrganizations(rows) { syncScope(); cancelOrganizations(); publishOrganizations(rows); host.catalogChanged('organizations'); },
      menu: kind => filterMenuModel(kind, host.route(), get().values, get().organizations, community),
      dispose() { cancelQuery(); cancelTags(); cancelOrganizations(); set({ tags: emptyTags(), searchResetRevision: get().searchResetRevision + 1 }); },
    };
  });
}
