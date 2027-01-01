import { createStore } from 'zustand/vanilla';
import { mainMenuItems } from './data';
import type { MainMenuAnchor, MainMenuEngine, MainMenuEntry, MainMenuLevel, MainMenuSnapshot } from './types';
type Navigation = 'ArrowDown' | 'ArrowUp' | 'Home' | 'End';
interface State {
  ready: boolean; open: boolean; anchor: MainMenuAnchor; submenu: string; nested: string;
  snapshot: MainMenuSnapshot;
  focused: Record<MainMenuLevel, number>;
  focus: { sequence: number; target: MainMenuLevel | 'trigger' };
  connect(engine: MainMenuEngine): void; publish(): void;
  openMenu(anchor?: MainMenuAnchor): void; toggle(anchor?: MainMenuAnchor): void;
  close(options?: { focusTrigger?: boolean }): void;
  hover(level: MainMenuLevel, index: number): void;
  focusItem(level: MainMenuLevel, index: number): void;
  navigate(level: MainMenuLevel, key: Navigation): void;
  enter(level: MainMenuLevel, index: number, focusFirstItem?: boolean): boolean;
  back(level: MainMenuLevel): void;
  activate(level: MainMenuLevel, index: number): void;
}
const emptySnapshot: MainMenuSnapshot = { submenus: {}, nestedSubmenus: {} };
export function mainMenuEntries(state: Pick<State, 'snapshot' | 'submenu' | 'nested'>, level: MainMenuLevel): readonly MainMenuEntry[] {
  return level === 'main' ? mainMenuItems : level === 'submenu' ? state.snapshot.submenus[state.submenu]?.items || [] : state.snapshot.nestedSubmenus[state.nested]?.items || [];
}
function enabled(entries: readonly MainMenuEntry[], index: number) {
  const item = entries[index]; return !!item && item !== 'separator' && !item.disabled;
}
export function createMainMenuStore() {
  let engine: MainMenuEngine | null = null, serialized = '';
  return createStore<State>()((set, get) => {
    const focus = (target: MainMenuLevel | 'trigger') => ({ sequence: get().focus.sequence + 1, target });
    const first = (level: MainMenuLevel) => mainMenuEntries(get(), level).findIndex((_, i, items) => enabled(items, i));
    const activeLevel = (level: MainMenuLevel) => get().open && (level === 'main' || (level === 'submenu' ? !!get().submenu : !!get().nested));
    function publish(force = false) {
      // Closed chrome must not evaluate selection/history/vector capabilities
      // on every canvas render. Opening takes a fresh engine snapshot.
      if (!engine || (!force && !get().open)) return;
      const next = engine.snapshot(), nextSerialized = JSON.stringify(next);
      const patch: Partial<State> = {};
      if (serialized !== nextSerialized) { serialized = nextSerialized; patch.snapshot = next; }
      if (get().open) {
        const anchor = engine.resolveAnchor(get().anchor);
        if (anchor === null) Object.assign(patch, { open: false, submenu: '', nested: '' });
        else {
          if (anchor !== get().anchor) patch.anchor = anchor;
          const parent = next.submenus[get().submenu];
          if (!parent && get().submenu) Object.assign(patch, { submenu: '', nested: '' });
          else if (get().nested && (!next.nestedSubmenus[get().nested] || !parent?.items.some(item => item !== 'separator' && !item.disabled && item.childMenu === get().nested))) patch.nested = '';
        }
      }
      if (Object.keys(patch).length) set(patch);
    }
    return {
      ready: false, open: false, anchor: 'header', submenu: '', nested: '', snapshot: emptySnapshot,
      focused: { main: -1, submenu: -1, nested: -1 }, focus: { sequence: 0, target: 'main' },
      connect(next) { engine = next; serialized = ''; set({ ready: true, open: false, submenu: '', nested: '', focused: { main: -1, submenu: -1, nested: -1 }, focus: { sequence: 0, target: 'main' } }); publish(true); },
      publish,
      openMenu(preferred = 'header') {
        if (!engine) return;
        const anchor = engine.resolveAnchor(preferred); if (anchor === null) return;
        engine.closeOtherMenus(); publish(true);
        set({ open: true, anchor, submenu: '', nested: '', focused: { main: 0, submenu: -1, nested: -1 }, focus: focus('main') });
      },
      toggle(anchor = 'header') { if (get().open) get().close(); else get().openMenu(anchor); },
      close({ focusTrigger = false } = {}) {
        if (!get().open && !focusTrigger) return;
        set({ open: false, submenu: '', nested: '', ...(focusTrigger ? { focus: focus('trigger') } : {}) });
      },
      hover(level, index) {
        if (!activeLevel(level)) return;
        const entry = mainMenuEntries(get(), level)[index];
        if (!entry || entry === 'separator') return;
        if (level === 'main') {
          const submenu = !entry.disabled && entry.action && get().snapshot.submenus[entry.action] ? entry.action : '';
          if (get().submenu !== submenu) set({ submenu, nested: '', focused: { ...get().focused, submenu: -1, nested: -1 } });
        } else if (level === 'submenu') {
          const nested = !entry.disabled && entry.childMenu && get().snapshot.nestedSubmenus[entry.childMenu] ? entry.childMenu : '';
          if (get().nested !== nested) set({ nested, focused: { ...get().focused, nested: -1 } });
        }
      },
      focusItem(level, index) {
        if (!activeLevel(level) || !enabled(mainMenuEntries(get(), level), index) || get().focused[level] === index) return;
        set({ focused: { ...get().focused, [level]: index } }); get().hover(level, index);
      },
      navigate(level, key) {
        if (!activeLevel(level)) return;
        const indices = mainMenuEntries(get(), level).flatMap((_, i, items) => enabled(items, i) ? [i] : []);
        if (!indices.length) return;
        const current = indices.indexOf(get().focused[level]);
        const position = key === 'Home' ? 0 : key === 'End' ? indices.length - 1 : key === 'ArrowDown' ? (current + 1) % indices.length : (current < 0 ? indices.length - 1 : (current + indices.length - 1) % indices.length);
        const index = indices[position]!; get().focusItem(level, index); set({ focus: focus(level) });
      },
      enter(level, index, focusFirstItem = true) {
        if (!activeLevel(level) || !enabled(mainMenuEntries(get(), level), index)) return false;
        const entry = mainMenuEntries(get(), level)[index]; if (!entry || entry === 'separator') return false;
        const target = level === 'main' && entry.action && get().snapshot.submenus[entry.action] ? 'submenu' : level === 'submenu' && entry.childMenu && get().snapshot.nestedSubmenus[entry.childMenu] ? 'nested' : null;
        if (!target) return false;
        get().hover(level, index);
        if (focusFirstItem) set({ focused: { ...get().focused, [target]: first(target) }, focus: focus(target) });
        return true;
      },
      back(level) {
        if (!activeLevel(level) || level === 'main') return;
        const parent: MainMenuLevel = level === 'nested' ? 'submenu' : 'main';
        const name = level === 'nested' ? get().nested : get().submenu;
        const index = mainMenuEntries(get(), parent).findIndex(item => item !== 'separator' && (level === 'nested' ? item.childMenu : item.action) === name);
        set({ ...(level === 'nested' ? { nested: '' } : { submenu: '', nested: '' }), focused: { ...get().focused, [parent]: index }, focus: focus(parent) });
      },
      activate(level, index) {
        if (!engine || !activeLevel(level)) return;
        publish();
        if (!activeLevel(level) || !enabled(mainMenuEntries(get(), level), index)) return;
        if (get().enter(level, index, false)) return;
        const entry = mainMenuEntries(get(), level)[index]; if (!entry || entry === 'separator') return;
        get().close(); engine.dispatch({ scope: level === 'main' ? 'main' : 'item', action: entry.action || '', label: entry.label }); publish();
      },
    };
  });
}
export const mainMenuStore = createMainMenuStore();
