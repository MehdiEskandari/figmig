import { createStore } from 'zustand/vanilla';

export interface SidebarModel {
  profile: { name: string; avatar: string; letter: string; background: string; color: string };
  workspace: { label: string; initial: string; avatarBg: string; avatarColor: string; logoUrl: string; planLabel: string; planTone: string };
  plan: { showUpgrade: boolean; showAdmin: boolean; nudgeHidden: boolean; nudgeMessage: string };
  route: string;
  menu: string;
  upgradeExpanded: boolean;
  unreadCount: number;
  starred: readonly { id: string; title: string; href: string }[];
  admin: null | { organization: boolean; title: string; active: string; pages: readonly { id: string; label: string; icon: string }[] };
}

export interface SidebarCommands {
  navigate(route: string): void;
  openMenu(kind: string, trigger: HTMLButtonElement): void;
  openUpgrade(trigger: HTMLButtonElement): void;
  selectAdminPage(page: string, organization: boolean): void;
  search(query: string): void;
  filterType(type: string): void;
}

interface SidebarState extends SidebarModel {
  commands: SidebarCommands | null;
  starredExpanded: boolean;
  searchValue: string;
  searchOpen: boolean;
  searchActiveIndex: number;
  update(model: Partial<SidebarModel>): void;
  connect(commands: SidebarCommands): void;
  toggleStarred(): void;
  setSearch(value: string): void;
  resetSearch(value: string): void;
  openSearch(): void;
  closeSearch(): void;
  setSearchActiveIndex(index: number): void;
  selectSearchType(type: string): void;
}

// One store per app instance. The adapter supplies server/controller snapshots;
// presentation state and its actions have a single owner here. No credentials
// or document engine records are persisted into this UI store.
export function createSidebarStore() {
  return createStore<SidebarState>()((set, get) => ({
    profile: { name: 'You', avatar: '', letter: 'Y', background: '', color: '' },
    workspace: { label: 'Workspace', initial: '', avatarBg: '', avatarColor: '', logoUrl: '', planLabel: 'Free', planTone: 'free' },
    plan: { showUpgrade: false, showAdmin: false, nudgeHidden: true, nudgeMessage: '' },
    route: 'recents', menu: '', upgradeExpanded: false, unreadCount: 0, starred: [], admin: null,
    commands: null, starredExpanded: true, searchValue: '', searchOpen: false, searchActiveIndex: -1,
    update: (model) => set(model),
    connect: (commands) => set({ commands }),
    toggleStarred: () => set((state) => ({ starredExpanded: !state.starredExpanded })),
    setSearch: (searchValue) => set({ searchValue, searchOpen: true, searchActiveIndex: -1 }),
    resetSearch: searchValue => set({ searchValue, searchOpen: false, searchActiveIndex: -1 }),
    openSearch: () => set({ searchOpen: true, searchActiveIndex: -1 }),
    closeSearch: () => set({ searchOpen: false, searchActiveIndex: -1 }),
    setSearchActiveIndex: (searchActiveIndex) => set({ searchActiveIndex }),
    selectSearchType: (searchType) => {
      set({ searchValue: '', searchOpen: !searchType, searchActiveIndex: -1 });
      get().commands?.filterType(searchType || 'all-files');
    },
  }));
}

export const sidebarStore = createSidebarStore();
