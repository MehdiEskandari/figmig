import { createStore } from 'zustand/vanilla';

export interface BulkActionsModel {
  ids: readonly string[]; count: number; isTrash: boolean; deleteModifierHeld: boolean;
  projects: readonly { id: string; name: string }[];
}
export interface BulkTrashModel { ids: readonly string[]; singleTitle: string }
interface BulkActionsState {
  model: BulkActionsModel; moveOpen: boolean; confirmation: BulkTrashModel | null;
  present(model: BulkActionsModel): void;
  setMoveOpen(open: boolean): void;
  showConfirmation(model: BulkTrashModel): void;
  takeConfirmation(): BulkTrashModel | null;
}
export const createBulkActionsStore = () => createStore<BulkActionsState>()((set, get) => ({
  model: { ids: [], count: 0, isTrash: false, deleteModifierHeld: false, projects: [] }, moveOpen: false, confirmation: null,
  present: model => set({ model, moveOpen: model.count > 0 && !model.isTrash && get().moveOpen }),
  setMoveOpen: open => set({ moveOpen: open && get().model.count > 0 && !get().model.isTrash }),
  showConfirmation: model => {
    const ids = [...new Set(model.ids.filter(Boolean))];
    set({ confirmation: ids.length ? { ...model, ids } : null, moveOpen: false });
  },
  // Retire before dispatching the destructive command; repeated clicks are inert.
  takeConfirmation: () => { const model = get().confirmation; set({ confirmation: null }); return model; },
}));
export const bulkActionsStore = createBulkActionsStore();
