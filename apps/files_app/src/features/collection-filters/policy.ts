import type { FloatingMenuModel, MenuOption } from '../menus/floating-menu-store';

export type FilterKey = 'sharedWith' | 'audience' | 'organizations' | 'files' | 'sort' | 'sharedDate' | 'order';
export type FileKind = 'all-files' | 'design' | 'figjam' | 'slides' | 'buzz' | 'site' | 'make';
export interface SortState { readonly sort: string; readonly order: string }
export type FilterLabels = Readonly<Record<FilterKey, string>>;
export interface FilterValues {
  labels: FilterLabels; projectSort: SortState; draftsSort: SortState;
  organization: string | null; tag: string; query: string; kind: FileKind;
}
export type FilterMenuConfig = { kind: 'listbox'; options: readonly MenuOption[] } | {
  kind: 'menu'; ariaLabel?: string; groups: readonly { stateKey: FilterKey; title: string; options: readonly MenuOption[] }[];
};
export interface OrganizationOption { readonly id: string; readonly name: string }
const options = (...pairs: readonly [string, string][]) => Object.freeze(pairs.map(([value, label]) => Object.freeze({ value, label })));
const alphabetical = options(['a-z', 'A-Z'], ['z-a', 'Z-A']);
const modified = options(['oldest-first', 'Oldest first'], ['newest-first', 'Newest first']);
const fileSorts = options(['alphabetical', 'Alphabetical'], ['date-created', 'Date created'], ['last-viewed', 'Last viewed']);
const projectSorts = options(['alphabetical', 'Alphabetical'], ['last-modified', 'Last modified']);
const draftsSorts = options(['alphabetical', 'Alphabetical'], ['date-created', 'Date created'], ['last-modified', 'Last modified']);
export const staticFilterMenus: Readonly<Record<Exclude<FilterKey, 'organizations' | 'order'>, FilterMenuConfig>> = Object.freeze({
  sharedWith: { kind: 'listbox', options: options(['shared-with', 'Shared with'], ['shared-by-team', 'My team'], ['shared-by-me', 'Me'], ['shared-by-anyone', 'Anyone']) },
  audience: { kind: 'listbox', options: options(['anyone', 'Anyone'], ['can-edit', 'Can edit'], ['can-view', 'Can view']) },
  files: { kind: 'listbox', options: options(['all-files', 'All files'], ['design', 'Design'], ['figjam', 'FigJam'], ['slides', 'Slides'], ['buzz', 'Buzz'], ['site', 'Site'], ['make', 'Make']) },
  sort: { kind: 'menu', groups: [{ stateKey: 'sort', title: 'Sort by', options: fileSorts }, { stateKey: 'order', title: 'Order', options: options(['ascending', 'Ascending'], ['descending', 'Descending']) }] },
  sharedDate: { kind: 'listbox', options: options(['date-shared', 'Date shared'], ['newest-shared', 'Newest first'], ['oldest-shared', 'Oldest first']) },
});
export const isFileKind = (value: unknown): value is FileKind => typeof value === 'string' && ['all-files', 'design', 'figjam', 'slides', 'buzz', 'site', 'make'].includes(value);
export const isFilterKey = (value: unknown): value is FilterKey => typeof value === 'string' && ['sharedWith', 'audience', 'organizations', 'files', 'sort', 'sharedDate', 'order'].includes(value);
export function preferenceRecord(input: unknown): Record<string, unknown> { return input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : {}; }
export function normalizeRouteSort(sort: unknown, order: unknown, drafts = false): SortState {
  const validSorts = drafts ? draftsSorts : projectSorts;
  const normalizedSort = validSorts.some(option => option.label === sort) ? sort as string : 'Last modified';
  const orders = normalizedSort === 'Alphabetical' ? alphabetical : modified;
  return Object.freeze({ sort: normalizedSort, order: orders.some(option => option.label === order) ? order as string : normalizedSort === 'Alphabetical' ? 'A-Z' : 'Newest first' });
}
export function initialFilterValues(input: unknown): FilterValues {
  const prefs = preferenceRecord(input);
  const labels = { sharedWith: 'Shared with', audience: 'Anyone', organizations: 'All organizations', files: 'All files', sort: 'Last viewed', sharedDate: 'Date shared', order: 'Descending' };
  for (const key of ['sharedWith', 'audience', 'sort', 'sharedDate', 'order'] as const) {
    const config = staticFilterMenus[key === 'order' ? 'sort' : key];
    const choices = config.kind === 'listbox' ? config.options : config.groups.find(group => group.stateKey === key)?.options || [];
    if (choices.some(option => option.label === prefs[key])) labels[key] = prefs[key] as string;
  }
  return { labels: Object.freeze(labels), projectSort: normalizeRouteSort(prefs.projectSort, prefs.projectOrder), draftsSort: normalizeRouteSort(prefs.draftsSort, prefs.draftsOrder, true),
    organization: typeof prefs.orgFilterId === 'string' && prefs.orgFilterId ? prefs.orgFilterId : null, tag: '', query: '', kind: 'all-files' };
}
export function menuConfig(kind: string, route: string, values: FilterValues, organizations: readonly OrganizationOption[], community = false): FilterMenuConfig | null {
  if (kind === 'sort' && (route === 'all-projects' || route === 'drafts')) {
    const state = route === 'drafts' ? values.draftsSort : values.projectSort;
    return { kind: 'menu', ariaLabel: state.sort, groups: [{ stateKey: 'sort', title: 'Sort by', options: route === 'drafts' ? draftsSorts : projectSorts }, { stateKey: 'order', title: 'Order', options: state.sort === 'Alphabetical' ? alphabetical : modified }] };
  }
  if (kind === 'organizations') return { kind: 'listbox', options: [{ value: 'all-organizations', label: 'All organizations' }, ...(community ? [{ value: 'community-imports', label: 'Community imports' }] : []), ...organizations.map(org => ({ value: org.id, label: org.name }))] };
  return Object.prototype.hasOwnProperty.call(staticFilterMenus, kind) ? staticFilterMenus[kind as keyof typeof staticFilterMenus] : null;
}
export function filterMenuModel(kind: string, route: string, values: FilterValues, organizations: readonly OrganizationOption[], community = false): FloatingMenuModel | null {
  const config = menuConfig(kind, route, values, organizations, community); if (!config) return null;
  if (config.kind === 'listbox') {
    const label = values.labels[kind as FilterKey];
    // Organizations have opaque ids; duplicate names must never select the wrong row.
    const selected = kind === 'organizations' ? values.organization || 'all-organizations' : config.options.find(option => option.label === label)?.value || '';
    return { type: 'filter', kind, label, selected, options: config.options };
  }
  const state = route === 'all-projects' ? values.projectSort : route === 'drafts' ? values.draftsSort : values.labels;
  return { type: 'sort', label: config.ariaLabel || 'Sort files', groups: config.groups.map(group => ({ key: group.stateKey, title: group.title, selected: group.options.find(option => option.label === state[group.stateKey as 'sort' | 'order'])?.value || '', options: group.options })) };
}
export interface SortableFile { title?: string; created_at?: string; lastViewedAt?: string; updated_at?: string }
export function sortFiles<T extends SortableFile>(cards: readonly T[], sort: SortState): T[] {
  const ascending = ['Ascending', 'Oldest first', 'A-Z'].includes(sort.order);
  return cards.slice().sort((a, b) => {
    const compare = sort.sort === 'Alphabetical' ? String(a.title || '').toLowerCase().localeCompare(String(b.title || '').toLowerCase())
      : sort.sort === 'Date created' ? (Date.parse(a.created_at || '') || 0) - (Date.parse(b.created_at || '') || 0)
      : (Date.parse((a.lastViewedAt || a.updated_at) || '') || 0) - (Date.parse((b.lastViewedAt || b.updated_at) || '') || 0);
    return ascending ? compare : -compare;
  });
}
