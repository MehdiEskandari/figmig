import { createStore } from 'zustand/vanilla';

export type ViewMode = 'grid' | 'list';
export type FilterKind = 'tag-filter' | 'sharedWith' | 'audience' | 'organizations' | 'files' | 'sort' | 'sharedDate';
export interface CollectionControlsModel {
  route: string;
  filesTab: string;
  trashTab: string;
  viewMode: ViewMode;
  menu: string;
  visibleFilters: readonly FilterKind[];
  labels: Record<Exclude<FilterKind, 'tag-filter'>, string>;
  tagLabel: string;
}
export type CollectionControlsPresentation = Omit<CollectionControlsModel, 'viewMode'>;
interface CollectionControlsCommands {
  selectView(mode: ViewMode): void;
  selectFilesTab(tab: string): void;
  selectTrashTab(tab: string): void;
  openFilter(kind: FilterKind, trigger: HTMLButtonElement): void;
}
interface ControlsState extends CollectionControlsModel {
  commands: CollectionControlsCommands | null;
  update(model: Partial<CollectionControlsPresentation>): void;
  connect(commands: CollectionControlsCommands): void;
  initializeViewMode(mode: unknown): void;
  selectViewMode(mode: unknown): boolean;
  hydrateViewMode(mode: unknown): boolean;
}
export function createCollectionControlsStore() {
  let viewTouched = false;
  const validViewMode = (mode: unknown): mode is ViewMode => mode === 'grid' || mode === 'list';
  return createStore<ControlsState>()((set, get) => ({
    route: 'recents', filesTab: 'recently-viewed', trashTab: 'files', viewMode: 'grid', menu: '',
    visibleFilters: ['tag-filter', 'organizations', 'files', 'sort'],
    labels: { sharedWith: 'Shared with', audience: 'Anyone', organizations: 'All organizations', files: 'All files', sort: 'Last viewed', sharedDate: 'Date shared' },
    tagLabel: 'All tags', commands: null,
    update: (model) => set({ ...model, viewMode: get().viewMode }), connect: (commands) => set({ commands }),
    initializeViewMode(mode) { viewTouched = false; set({ viewMode: validViewMode(mode) ? mode : 'grid' }); },
    selectViewMode(mode) {
      if (!validViewMode(mode)) return false;
      viewTouched = true;
      if (mode === get().viewMode) return false;
      set({ viewMode: mode }); return true;
    },
    hydrateViewMode(mode) {
      if (viewTouched || !validViewMode(mode) || mode === get().viewMode) return false;
      set({ viewMode: mode }); return true;
    },
  }));
}
export const collectionControlsStore = createCollectionControlsStore();
export type { CollectionControlsCommands };
