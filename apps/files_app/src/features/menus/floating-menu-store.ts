import { createStore } from 'zustand/vanilla';
import type { AccountMenuModel, HelpMenuModel, ThemeMode, WorkspaceMenuModel } from './account-menu-model';
import type { NotificationsMenuModel } from './notification-model';

export interface MenuOption { value: string; label: string }
export type FloatingMenuModel = AccountMenuModel | HelpMenuModel | WorkspaceMenuModel | NotificationsMenuModel | {
  type: 'filter'; kind: string; label: string; selected: string; options: readonly MenuOption[];
} | {
  type: 'sort'; label: string; groups: readonly { key: string; title: string; selected: string; options: readonly MenuOption[] }[];
} | {
  type: 'tags'; selected: string; loading: boolean; loaded: boolean; tags: readonly { tag: string; count: number }[];
} | {
  type: 'creation'; mode: 'project-create' | 'draft-create' | 'product-more';
} | {
  type: 'actions'; variant: 'project' | 'team'; label: string;
};
export interface FloatingMenuCommands {
  select(kind: string, value: string): void;
  selectTag(tag: string): void;
  create(mode: string, action: string): void;
  action(variant: 'project' | 'team', action: string, label: string): void;
  utility(action: string): void;
  workspace(id: string): void;
  workspaceAction(action: 'create' | 'settings' | 'request-seat'): void;
  organization(id: string): void;
  switchAccount(id: string): void;
  theme(mode: ThemeMode): void;
  notificationTab(tab: NotificationsMenuModel['tab']): void;
  notificationSource(id: string): void;
  notification(action: 'retry' | 'more' | 'accept' | 'decline' | 'open', id?: string, link?: string): void;
  dismiss(): void;
}
interface MenuState {
  model: FloatingMenuModel | null;
  commands: FloatingMenuCommands | null;
  accountSubmenu: boolean;
  notificationFilterOpen: boolean;
  setAccountSubmenu(open: boolean): void;
  setNotificationFilter(open: boolean): void;
  present(model: FloatingMenuModel): void;
  clear(): void;
  connect(commands: FloatingMenuCommands): void;
}
export const createFloatingMenuStore = () => createStore<MenuState>()((set) => ({
  model: null, commands: null, accountSubmenu: false, notificationFilterOpen: false,
  present: (model) => set((s) => ({ model,
    accountSubmenu: model.type === s.model?.type ? s.accountSubmenu : false,
    notificationFilterOpen: model.type === s.model?.type ? s.notificationFilterOpen : false,
  })),
  clear: () => set({ model: null, accountSubmenu: false, notificationFilterOpen: false }),
  setAccountSubmenu: (accountSubmenu) => set({ accountSubmenu }),
  setNotificationFilter: (notificationFilterOpen) => set({ notificationFilterOpen }),
  connect: (commands) => set({ commands }),
}));
export const floatingMenuStore = createFloatingMenuStore();
