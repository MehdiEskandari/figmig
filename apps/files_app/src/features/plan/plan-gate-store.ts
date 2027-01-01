import { createStore } from 'zustand/vanilla';
export interface PlanGateModel { reason: 'quota' | 'role'; workspaceName?: string }
interface PlanGateState { model: PlanGateModel | null; present(model: PlanGateModel): void; close(): void }
export const createPlanGateStore = () => createStore<PlanGateState>()(set => ({
  model: null, present: model => set({ model }), close: () => set({ model: null }),
}));
export const planGateStore = createPlanGateStore();
