import { createStore } from 'zustand/vanilla';
import { projectMenuGroups, projectSubmenuItems } from './data';
import type { ProjectMenuEngine, ProjectMenuLevel, ProjectMenuSnapshot, ProjectSubmenu } from './types';
type Navigation = 'ArrowDown' | 'ArrowUp' | 'Home' | 'End';
type FocusTarget = ProjectMenuLevel | 'panel' | 'trigger';
const snapshotCopy = (s: ProjectMenuSnapshot): ProjectMenuSnapshot => Object.freeze({ documentKey: String(s.documentKey || ''), historyOpen: s.historyOpen === true, starred: s.starred === true, colorProfile: s.colorProfile === 'display-p3' ? 'display-p3' : 'srgb', renaming: s.renaming === true, fileActionsRestricted: s.fileActionsRestricted === true, activeBranchId: String(s.activeBranchId || ''), activeBranchServerOwned: s.activeBranchServerOwned === true, hasBranches: s.hasBranches === true });
const empty = snapshotCopy({ documentKey: '', historyOpen: false, starred: false, colorProfile: 'srgb', renaming: false, fileActionsRestricted: false, activeBranchId: '', activeBranchServerOwned: false, hasBranches: false });
interface State {
  ready: boolean; open: boolean; submenu: ProjectSubmenu | ''; snapshot: ProjectMenuSnapshot;
  focused: Record<ProjectMenuLevel, string>; focus: { sequence: number; target: FocusTarget };
  connect(engine: ProjectMenuEngine): void; publish(): void;
  openMenu(edge?: 'first' | 'last'): void; toggle(): void; close(options?: { focusTrigger?: boolean }): void;
  hover(id: string): void; focusItem(level: ProjectMenuLevel, id: string): void;
  navigate(level: ProjectMenuLevel, key: Navigation): void;
  enter(id: string, focusFirst?: boolean): boolean; back(): void;
  activate(level: ProjectMenuLevel, id: string): void;
}
export function projectMenuEntries(state: Pick<State, 'snapshot' | 'submenu'>, level: ProjectMenuLevel) {
  return level === 'main' ? projectMenuGroups(state.snapshot).flat() : projectSubmenuItems(state.snapshot, state.submenu);
}
export function createProjectMenuStore() {
  let engine: ProjectMenuEngine | null = null, serialized = '';
  return createStore<State>()((set, get) => {
    const focus = (target: FocusTarget) => ({ sequence: get().focus.sequence + 1, target });
    const item = (level: ProjectMenuLevel, id: string) => projectMenuEntries(get(), level).find(row => row.id === id && !row.disabled && !row.hidden);
    const allowed = (level: ProjectMenuLevel) => get().open && (level === 'main' || !!get().submenu);
    function publish() {
      if (!engine) return;
      const snapshot = snapshotCopy(engine.snapshot()), next = JSON.stringify(snapshot), current = get();
      const changed = serialized !== next, replaced = current.snapshot.documentKey !== snapshot.documentKey || current.snapshot.activeBranchId !== snapshot.activeBranchId;
      const mustClose = current.open && (replaced || snapshot.renaming || !engine.isTriggerVisible());
      if (changed) serialized = next;
      if (changed || mustClose) set({ ...(changed ? { snapshot } : {}), ...(mustClose ? { open: false, submenu: '' } : {}) });
    }
    return {
      ready: false, open: false, submenu: '', snapshot: empty, focused: { main: '', submenu: '' }, focus: { sequence: 0, target: 'panel' },
      connect(next) { engine = next; serialized = ''; set({ ready: true, open: false, submenu: '', focused: { main: '', submenu: '' }, focus: { sequence: 0, target: 'panel' } }); publish(); },
      publish,
      openMenu(edge) {
        if (!engine) return;
        publish(); if (get().snapshot.renaming || !engine.isTriggerVisible()) return;
        engine.closeOtherMenus();
        const rows = projectMenuEntries(get(), 'main').filter(row => !row.disabled && !row.hidden);
        set({ open: true, submenu: '', focused: { main: edge ? (edge === 'first' ? rows[0] : rows.at(-1))?.id || '' : '', submenu: '' }, focus: focus(edge ? 'main' : 'panel') });
      },
      toggle() { if (get().open) get().close(); else get().openMenu(); },
      close({ focusTrigger = false } = {}) {
        if (!get().open && !focusTrigger) return;
        set({ open: false, submenu: '', ...(focusTrigger ? { focus: focus('trigger') } : {}) });
      },
      hover(id) {
        if (!get().open) return;
        const submenu = item('main', id)?.submenu || '';
        if (submenu !== get().submenu) set({ submenu, focused: { ...get().focused, submenu: '' } });
      },
      focusItem(level, id) {
        if (!allowed(level) || !item(level, id) || get().focused[level] === id) return;
        set({ focused: { ...get().focused, [level]: id } }); if (level === 'main') get().hover(id);
      },
      navigate(level, key) {
        if (!allowed(level)) return;
        const rows = projectMenuEntries(get(), level).filter(row => !row.disabled && !row.hidden); if (!rows.length) return;
        const current = rows.findIndex(row => row.id === get().focused[level]);
        const index = key === 'Home' ? 0 : key === 'End' ? rows.length - 1 : key === 'ArrowDown' ? (current + 1) % rows.length : current < 0 ? rows.length - 1 : (current + rows.length - 1) % rows.length;
        get().focusItem(level, rows[index]!.id); set({ focus: focus(level) });
      },
      enter(id, focusFirst = true) {
        const submenu = allowed('main') ? item('main', id)?.submenu : null; if (!submenu) return false;
        get().hover(id);
        if (focusFirst) set({ focused: { ...get().focused, submenu: projectSubmenuItems(get().snapshot, submenu)[0]?.id || '' }, focus: focus('submenu') });
        return true;
      },
      back() {
        if (!get().open || !get().submenu) return;
        set({ focused: { ...get().focused, main: get().submenu }, submenu: '', focus: focus('main') });
      },
      activate(level, id) {
        if (!engine || !allowed(level)) return;
        publish(); if (!allowed(level)) return;
        const selected = item(level, id); if (!selected) return;
        if (level === 'main' && get().enter(id, false)) return;
        if (!selected.action) return;
        get().close(); engine.dispatch(selected.action); publish();
      },
    };
  });
}
export const projectMenuStore = createProjectMenuStore();
