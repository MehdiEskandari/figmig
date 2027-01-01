import { createStore } from 'zustand/vanilla';
import type { KeyboardShortcutsEngine, ShortcutFeedback, ShortcutFocusTarget, ShortcutOpenOptions, ShortcutRow, ShortcutTabId } from './types';
import { KEYBOARD_SHORTCUT_TABS, KEYBOARD_SHORTCUT_TAB_LOOKUP, KEYBOARD_SHORTCUT_DEFAULT_LAYOUT_ID, KEYBOARD_SHORTCUT_LAYOUT_LOOKUP, KEYBOARD_SHORTCUT_LAYOUT_CHOICES, KEYBOARD_SHORTCUT_FEEDBACK_FIRST_DELAY_MS, KEYBOARD_SHORTCUT_FEEDBACK_FIRST_DURATION_MS, KEYBOARD_SHORTCUT_TAB_COMPLETE_ROW_STAGGER_MS } from './data';
import { keyboardShortcutEventMatchesBinding, keyboardShortcutEventSignature, keyboardShortcutFeedbackDuration, keyboardShortcutKeyBindings, keyboardShortcutRowsForTab, keyboardShortcutTabIdFromRowId } from './policy';

interface Dependencies {
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  now?: () => number;
  setTimeout?: (callback: () => void, delay: number) => number;
  clearTimeout?: (timer: number) => void;
}
interface KeyboardShortcutsState {
  ready: boolean; open: boolean; tab: ShortcutTabId;
  layoutId: string; layoutOpen: boolean; layoutFocused: string;
  learned: ReadonlySet<string>; completed: ReadonlySet<string>; feedback: ShortcutFeedback | null;
  focus: { sequence: number; target: ShortcutFocusTarget; id: string };
  connect(engine: KeyboardShortcutsEngine): void; disconnect(): void;
  openPanel(options?: ShortcutOpenOptions): void; close(options?: { focusTrigger?: boolean }): void;
  selectTab(id: string, options?: { focusTab?: boolean }): void; navigateTab(key: 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End'): void;
  toggleLayout(open?: boolean): void; selectLayout(id: string): void;
  focusLayout(id: string): void; navigateLayout(key: 'ArrowUp' | 'ArrowDown' | 'Home' | 'End'): void;
  captureKeydown(event: KeyboardEvent): void;
  closeForEscape(event: KeyboardEvent): boolean;
  feedbackForLabel(tabId: string, label: string): boolean;
}
const layoutStorageKey = 'figma-viewer:keyboard-shortcuts-layout';
function browserStorage() { try { return globalThis.localStorage || null; } catch { return null; } }
export function createKeyboardShortcutsStore(dependencies: Dependencies = {}) {
  const storage = dependencies.storage === undefined ? browserStorage() : dependencies.storage;
  const now = dependencies.now || Date.now;
  const schedule = dependencies.setTimeout || ((callback, delay) => globalThis.setTimeout(callback, delay));
  const cancel = dependencies.clearTimeout || (timer => globalThis.clearTimeout(timer));
  let engine: KeyboardShortcutsEngine | null = null, epoch = 0, feedbackTimer = 0, completionTimer = 0, nonce = 0;
  let previousSignature = '', previousAt = 0;
  const queuedTimers = new Set<number>();
  let layoutId = KEYBOARD_SHORTCUT_DEFAULT_LAYOUT_ID;
  try { const saved = storage?.getItem(layoutStorageKey); if (saved && KEYBOARD_SHORTCUT_LAYOUT_LOOKUP[saved]) layoutId = saved; } catch { /* Session-only selection remains available. */ }
  return createStore<KeyboardShortcutsState>()((set, get) => {
    const requestFocus = (target: ShortcutFocusTarget, id = '') => ({ sequence: get().focus.sequence + 1, target, id });
    const validTab = (id: string | undefined): ShortcutTabId => KEYBOARD_SHORTCUT_TAB_LOOKUP[id || '']?.id || 'essential';
    function clearTimers() {
      if (feedbackTimer) cancel(feedbackTimer);
      if (completionTimer) cancel(completionTimer);
      feedbackTimer = 0; completionTimer = 0;
    }
    function retire() {
      epoch++; clearTimers();
      for (const timer of queuedTimers) cancel(timer);
      queuedTimers.clear(); previousSignature = ''; previousAt = 0;
    }
    function expireFeedback(delay: number, expectedNonce: number) {
      const lifetime = epoch;
      feedbackTimer = schedule(() => {
        if (lifetime !== epoch || get().feedback?.nonce !== expectedNonce) return;
        feedbackTimer = 0; set({ feedback: null });
      }, delay);
    }
    function maybeCompleteTab(tabId: ShortcutTabId) {
      if (get().completed.has(tabId)) return;
      const rows = keyboardShortcutRowsForTab(KEYBOARD_SHORTCUT_TAB_LOOKUP[tabId]);
      if (!rows.length || rows.some(row => !get().learned.has(row.rowId))) return;
      const lifetime = epoch;
      completionTimer = schedule(() => {
        if (lifetime !== epoch || !get().open || get().completed.has(tabId)) return;
        completionTimer = 0; clearTimers();
        const feedbackRows = rows.map((row, index) => ({ rowId: row.rowId, rowDelay: index * KEYBOARD_SHORTCUT_TAB_COMPLETE_ROW_STAGGER_MS, keyDelay: index * KEYBOARD_SHORTCUT_TAB_COMPLETE_ROW_STAGGER_MS }));
        const completed = new Set(get().completed); completed.add(tabId);
        const feedback: ShortcutFeedback = { type: 'tab-complete', tabId, rows: feedbackRows, nonce: ++nonce };
        set({ completed, feedback });
        expireFeedback(Math.max(feedbackRows.length - 1, 0) * KEYBOARD_SHORTCUT_TAB_COMPLETE_ROW_STAGGER_MS + KEYBOARD_SHORTCUT_FEEDBACK_FIRST_DURATION_MS + 48, feedback.nonce);
      }, KEYBOARD_SHORTCUT_FEEDBACK_FIRST_DELAY_MS + KEYBOARD_SHORTCUT_FEEDBACK_FIRST_DURATION_MS + 32);
    }
    function feedbackForRow(row: ShortcutRow) {
      if (!get().open) return;
      clearTimers();
      const mode = get().learned.has(row.rowId) ? 'repeat' : 'first';
      const learned = new Set(get().learned); learned.add(row.rowId);
      const feedback: ShortcutFeedback = { type: 'row', rowId: row.rowId, mode, nonce: ++nonce };
      set({ learned, feedback });
      expireFeedback(keyboardShortcutFeedbackDuration(mode, keyboardShortcutKeyBindings(row.item.bindings).length) + 24, feedback.nonce);
      maybeCompleteTab(validTab(keyboardShortcutTabIdFromRowId(row.rowId)));
    }
    return {
      ready: false, open: false, tab: 'essential', layoutId, layoutOpen: false, layoutFocused: layoutId,
      learned: new Set(), completed: new Set(), feedback: null, focus: { sequence: 0, target: 'tab', id: 'essential' },
      connect(next) { retire(); engine = next; set({ ready: true, open: false, tab: 'essential', layoutOpen: false, learned: new Set(), completed: new Set(), feedback: null }); },
      disconnect() { retire(); engine = null; set({ ready: false, open: false, tab: 'essential', layoutOpen: false, learned: new Set(), completed: new Set(), feedback: null }); },
      openPanel({ tabId, focus = 'tab' } = {}) {
        if (!engine) return;
        const tab = validTab(tabId || get().tab);
        engine.closeOtherMenus();
        if (!get().open) {
          retire(); set({ learned: new Set(), completed: new Set(), feedback: null });
        } else if (tab !== get().tab) {
          retire(); set({ feedback: null });
        }
        set({ open: true, tab, layoutOpen: false, focus: requestFocus(focus, tab) });
      },
      close({ focusTrigger = false } = {}) {
        if (!get().open && !focusTrigger) return;
        retire(); set({ open: false, tab: 'essential', layoutOpen: false, learned: new Set(), completed: new Set(), feedback: null });
        if (focusTrigger) engine?.restoreHelpFocus();
      },
      selectTab(id, { focusTab = false } = {}) {
        if (!get().open) return;
        const tab = validTab(id);
        if (tab === get().tab && !focusTab) return;
        if (tab !== get().tab) retire();
        set({ tab, layoutOpen: false, ...(tab !== get().tab ? { feedback: null } : {}), ...(focusTab ? { focus: requestFocus('tab', tab) } : {}) });
      },
      navigateTab(key) {
        const index = KEYBOARD_SHORTCUT_TABS.findIndex(tab => tab.id === get().tab), count = KEYBOARD_SHORTCUT_TABS.length;
        const next = key === 'Home' ? 0 : key === 'End' ? count - 1 : (index + (key === 'ArrowLeft' ? -1 : 1) + count) % count;
        get().selectTab(KEYBOARD_SHORTCUT_TABS[next]!.id, { focusTab: true });
      },
      toggleLayout(open = !get().layoutOpen) {
        if (!get().open || get().tab !== 'layout') return;
        set({ layoutOpen: open, layoutFocused: get().layoutId, focus: requestFocus(open ? 'option' : 'picker', get().layoutId) });
      },
      selectLayout(id) {
        if (!get().open || get().tab !== 'layout' || !KEYBOARD_SHORTCUT_LAYOUT_LOOKUP[id]) return;
        try { storage?.setItem(layoutStorageKey, id); } catch { /* Keep the valid session choice when storage is unavailable. */ }
        set({ layoutId: id, layoutOpen: false, layoutFocused: id, focus: requestFocus('picker') });
      },
      focusLayout(id) { if (get().layoutOpen && KEYBOARD_SHORTCUT_LAYOUT_LOOKUP[id] && id !== get().layoutFocused) set({ layoutFocused: id }); },
      navigateLayout(key) {
        if (!get().layoutOpen) return;
        const count = KEYBOARD_SHORTCUT_LAYOUT_CHOICES.length, index = KEYBOARD_SHORTCUT_LAYOUT_CHOICES.findIndex(layout => layout.id === get().layoutFocused);
        const next = key === 'Home' ? 0 : key === 'End' ? count - 1 : (index + (key === 'ArrowUp' ? -1 : 1) + count) % count;
        const layoutFocused = KEYBOARD_SHORTCUT_LAYOUT_CHOICES[next]!.id;
        set({ layoutFocused, focus: requestFocus('option', layoutFocused) });
      },
      captureKeydown(event) {
        if (!engine || !get().open || engine.isEditableTarget(event.target)) return;
        // Drawer controls own their navigation. Practice shortcuts still route
        // through the existing engine when focus is on a tab or the canvas.
        const target = event.target;
        if (typeof Element !== 'undefined' && target instanceof Element) {
          if (target.closest('[data-keyboard-shortcuts-layout-picker], [data-keyboard-shortcuts-layout-option], [data-keyboard-shortcuts-close]')) return;
          if (target.closest('[data-keyboard-shortcuts-tab]') && ['Home', 'End', 'ArrowLeft', 'ArrowRight', 'Enter', ' '].includes(event.key)) return;
          if (target.closest('#editor-help-menu-root, #editor-main-menu-root, #editor-profile-menu-root')) return;
          if (target.closest('[role="menu"], [role="menuitem"], [aria-haspopup="menu"], #keyboard-shortcuts-content a')) return;
        }
        const timestamp = now();
        const tab = get().tab;
        const row = keyboardShortcutRowsForTab(KEYBOARD_SHORTCUT_TAB_LOOKUP[tab]).find(row => keyboardShortcutEventMatchesBinding(event, row.item.bindings, { previousSignature, previousAt, now: timestamp }));
        if (!['Alt', 'Control', 'Meta', 'Shift'].includes(event.key)) { previousSignature = keyboardShortcutEventSignature(event); previousAt = timestamp; }
        if (!row) return;
        const commandId = engine.shortcutCommand(event);
        engine.markFeedbackEvent(event, commandId);
        if (commandId !== 'clipboard.paste') event.preventDefault();
        const lifetime = epoch;
        const timer = schedule(() => {
          queuedTimers.delete(timer);
          if (lifetime === epoch && get().open && get().tab === tab) feedbackForRow(row);
        }, 0);
        queuedTimers.add(timer);
      },
      closeForEscape(event) {
        if (!engine || !get().open || event.key !== 'Escape' || event.defaultPrevented || engine.isEditableTarget(event.target)) return false;
        event.preventDefault(); event.stopImmediatePropagation();
        get().close({ focusTrigger: true });
        return true;
      },
      feedbackForLabel(tabId, label) {
        if (!get().open || get().tab !== tabId) return false;
        const row = keyboardShortcutRowsForTab(KEYBOARD_SHORTCUT_TAB_LOOKUP[tabId]).find(row => row.item.label === label);
        if (!row) return false;
        const current = get().feedback;
        if (current?.type !== 'row' || current.rowId !== row.rowId) feedbackForRow(row);
        return true;
      },
    };
  });
}
export const keyboardShortcutsStore = createKeyboardShortcutsStore();
