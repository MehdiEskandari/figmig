import { createStore } from 'zustand/vanilla';
import { helpMenuHints, helpMenuSelectableItems } from './data';
import type { HelpMenuAction, HelpMenuEngine, HelpMenuFocus, HelpMenuNavigation } from './types';

interface HelpMenuState {
  ready: boolean;
  open: boolean;
  focused: number | null;
  focus: { sequence: number; target: 'item' | 'trigger' };
  connect(engine: HelpMenuEngine): void;
  disconnect(): void;
  openMenu(options?: { focus?: HelpMenuFocus }): void;
  toggle(): void;
  close(options?: { focusTrigger?: boolean }): void;
  focusItem(index: number): void;
  navigate(key: HelpMenuNavigation): void;
  runAction(action: HelpMenuAction): void;
}

export function createHelpMenuStore() {
  let engine: HelpMenuEngine | null = null;
  const count = helpMenuSelectableItems.length;
  const actions = new Set(helpMenuSelectableItems.flatMap(item => item.action ? [item.action] : []));
  return createStore<HelpMenuState>()((set, get) => {
    const requestFocus = (target: 'item' | 'trigger') => ({ sequence: get().focus.sequence + 1, target });
    return {
      ready: false, open: false, focused: null, focus: { sequence: 0, target: 'item' },
      connect(next) { engine = next; set({ ready: true, open: false, focused: null }); },
      disconnect() { engine = null; set({ ready: false, open: false, focused: null }); },
      openMenu({ focus } = {}) {
        if (!engine) return;
        engine.closeOtherMenus();
        set({ open: true, focused: focus === 'first' ? 0 : focus === 'last' ? count - 1 : null,
          ...(focus ? { focus: requestFocus('item') } : {}) });
      },
      toggle() { if (get().open) get().close(); else get().openMenu(); },
      close({ focusTrigger = false } = {}) {
        if (!get().open && !focusTrigger) return;
        set({ open: false, ...(focusTrigger ? { focus: requestFocus('trigger') } : {}) });
      },
      focusItem(index) {
        if (!get().open || !Number.isInteger(index) || index < 0 || index >= count || get().focused === index) return;
        set({ focused: index });
      },
      navigate(key) {
        if (!get().open) return;
        const current = get().focused;
        const focused = key === 'Home' ? 0 : key === 'End' ? count - 1
          : current === null ? key === 'ArrowUp' ? count - 1 : 0
          : (current + (key === 'ArrowUp' ? -1 : 1) + count) % count;
        set({ focused, focus: requestFocus('item') });
      },
      runAction(action) {
        if (!engine || !get().open || !actions.has(action)) return;
        // Drawer focus belongs to its existing engine controller. Closing the
        // menu must not queue a later effect that steals that focus back.
        get().close();
        if (action === 'keyboard-shortcuts') engine.openKeyboardShortcuts({ tabId: 'essential', focus: 'tab' });
        else if (action === 'change-keyboard-layout') engine.openKeyboardShortcuts({ tabId: 'layout', focus: 'picker' });
        else engine.showHint(helpMenuHints[action] || 'Help is unavailable for this command.', 1800);
      },
    };
  });
}
export const helpMenuStore = createHelpMenuStore();
