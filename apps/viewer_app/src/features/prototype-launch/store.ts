import { createStore } from 'zustand/vanilla';
import type { PrototypeLaunchEngine, PrototypeViewMode } from './types';
const modes = ['present', 'preview'] as const;
type Navigation = 'ArrowDown' | 'ArrowUp' | 'Home' | 'End';
interface State {
  ready: boolean; open: boolean; mode: PrototypeViewMode; focused: PrototypeViewMode;
  focus: { sequence: number; target: 'item' | 'trigger' };
  connect(engine: PrototypeLaunchEngine): void; publish(): void;
  toggle(): void; close(options?: { focusTrigger?: boolean }): void;
  focusItem(mode: PrototypeViewMode): void; navigate(key: Navigation): void;
  launch(mode: PrototypeViewMode, returnFocus: HTMLElement | null): boolean;
}
export function createPrototypeLaunchStore() {
  let engine: PrototypeLaunchEngine | null = null;
  return createStore<State>()((set, get) => {
    const requestFocus = (target: 'item' | 'trigger') => ({ sequence: get().focus.sequence + 1, target });
    function publish() {
      if (!engine) return;
      const mode = engine.snapshot();
      if (mode !== get().mode) set({ mode });
    }
    return {
      ready: false, open: false, mode: 'present', focused: 'present', focus: { sequence: 0, target: 'item' },
      connect(next) { engine = next; set({ ready: true, open: false }); publish(); },
      publish,
      toggle() {
        if (!engine) return;
        if (get().open) { get().close(); return; }
        engine.closeOtherMenus(); publish();
        set({ open: true, focused: get().mode, focus: requestFocus('item') });
      },
      close({ focusTrigger = false } = {}) {
        if (!get().open && !focusTrigger) return;
        set({ open: false, ...(focusTrigger ? { focus: requestFocus('trigger') } : {}) });
      },
      focusItem(focused) { if (focused !== get().focused) set({ focused }); },
      navigate(key) {
        if (!get().open) return;
        const current = modes.indexOf(get().focused);
        const next = key === 'Home' ? 0 : key === 'End' ? modes.length - 1 : key === 'ArrowDown' ? (current + 1) % modes.length : (current + modes.length - 1) % modes.length;
        set({ focused: modes[next], focus: requestFocus('item') });
      },
      launch(mode, returnFocus) {
        if (!engine) return false;
        // Keep window.open inside the original user activation. The engine
        // owns iframe focus; no effect should steal it after this command.
        get().close();
        const launched = engine.launch(mode, returnFocus);
        publish();
        if (!launched) get().close({ focusTrigger: true });
        return launched;
      },
    };
  });
}
export const prototypeLaunchStore = createPrototypeLaunchStore();
