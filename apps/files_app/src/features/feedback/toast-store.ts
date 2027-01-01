import { createStore } from 'zustand/vanilla';

export interface ToastRequest {
  message: string; variant?: 'plain' | 'progress'; spinner?: boolean;
  sticky?: boolean; durationMs?: number; onCancel?: (() => void) | null;
}
interface ToastState {
  model: ToastRequest | null;
  show(request: ToastRequest): void;
  cancel(): void;
  dismiss(): void;
}
export function createToastStore(clock = { setTimeout: globalThis.setTimeout.bind(globalThis), clearTimeout: globalThis.clearTimeout.bind(globalThis) }) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clear = () => { if (timer !== undefined) clock.clearTimeout(timer); timer = undefined; };
  return createStore<ToastState>()((set, get) => ({
    model: null,
    show: (model) => {
      clear(); set({ model });
      if (!model.sticky) timer = clock.setTimeout(() => { timer = undefined; set({ model: null }); }, model.durationMs || 1800);
    },
    cancel: () => {
      const model = get().model;
      if (!model?.onCancel) return;
      const cancel = model.onCancel;
      set({ model: { ...model, onCancel: null } });
      cancel();
    },
    dismiss: () => { clear(); set({ model: null }); },
  }));
}
export const toastStore = createToastStore();
