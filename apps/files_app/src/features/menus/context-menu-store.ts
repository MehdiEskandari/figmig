import { createStore } from 'zustand/vanilla';

export type ContextMenuItem = { separator: true } | { separator?: false; id: string; label: string; icon: string; shortcut?: string; danger?: boolean };
export interface ContextMenuModel { owner: 'document' | 'project'; id: string; title: string; items: readonly ContextMenuItem[] }
export interface ContextMenuCommands { action(owner: ContextMenuModel['owner'], action: string, id: string): void; dismiss(): void }
interface ContextMenuState {
  model: ContextMenuModel | null; commands: ContextMenuCommands | null;
  present(model: ContextMenuModel): void; clear(): void; connect(commands: ContextMenuCommands): void;
}
export const contextMenuStore = createStore<ContextMenuState>()((set) => ({
  model: null, commands: null, present: (model) => set({ model }), clear: () => set({ model: null }), connect: (commands) => set({ commands }),
}));
