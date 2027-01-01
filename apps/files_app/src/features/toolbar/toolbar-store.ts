import { createStore } from 'zustand/vanilla';

export type ToolbarAction = 'title-menu' | 'create-project' | 'share' | 'settings' | 'favorite' | 'new-design' | 'empty-trash';
export interface ToolbarModel {
  route: string;
  title: string;
  workspace: { initial: string; background: string; color: string };
  canCreateDesign: boolean;
  createDesignTitle: string;
  favorite: boolean;
  menu: string;
  emptyTrashVisible: boolean;
}
export interface ToolbarCommands {
  action(action: ToolbarAction, trigger: HTMLButtonElement): void;
  openMenu(kind: string, trigger: HTMLButtonElement): void;
  importFile(file: File): Promise<void>;
}
interface ToolbarState extends ToolbarModel {
  commands: ToolbarCommands | null;
  update(model: Partial<ToolbarModel>): void;
  connect(commands: ToolbarCommands): void;
}
export const toolbarStore = createStore<ToolbarState>()((set) => ({
  route: 'recents', title: 'Recents', workspace: { initial: '?', background: 'rgb(102, 119, 153)', color: '#fff' },
  canCreateDesign: true, createDesignTitle: '', favorite: false, menu: '', emptyTrashVisible: false,
  commands: null, update: (model) => set(model), connect: (commands) => set({ commands }),
}));
