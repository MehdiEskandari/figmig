import { createStore } from 'zustand/vanilla';
import { historyActionEnabled, versionHistoryActions } from './data';
import type { VersionHistoryAction, VersionHistoryEngine, VersionHistorySnapshot, VersionHistorySubmission } from './types';
type FocusTarget = 'filter-trigger' | 'menu-item' | 'row' | 'row-trigger' | 'close' | 'add' | 'dialog-title';
type Menu = 'filter' | 'row' | '';
type Navigation = 'ArrowDown' | 'ArrowUp' | 'Home' | 'End';
interface Dialog extends VersionHistorySubmission { generation: number; saving: boolean }
interface State {
  ready: boolean; snapshot: VersionHistorySnapshot;
  filter: 'all' | 'yours'; showAutosaves: boolean; autosavesExpanded: boolean; visibleAutosaveLimit: number;
  menu: Menu; rowMenuId: string; menuIndex: number;
  dialog: Dialog | null; focus: { sequence: number; target: FocusTarget; id: string };
  connect(engine: VersionHistoryEngine): void; publish(): void;
  addVersion(): void; closeHistory(): void; select(entryId: string, focus?: boolean): void;
  toggleFilterMenu(): void; openRowMenu(entryId: string): void; closeMenus(restoreFocus?: boolean): void;
  navigateMenu(key: Navigation): void; focusMenuItem(index: number): void;
  chooseFilter(value: 'all' | 'yours' | 'autosaves'): void; toggleAutosaves(): void; showOlder(): void;
  runAction(action: VersionHistoryAction): Promise<void>;
  openDialog(mode?: 'add' | 'edit', entryId?: string): void; closeDialog(options?: { focusAdd?: boolean }): void;
  editDraft(field: 'title' | 'description', value: string): void; saveDialog(): Promise<boolean>;
}
const empty: VersionHistorySnapshot = Object.freeze({ scopeKey: '', open: false, selectedId: 'current', previewEntryId: '', mutationBusy: false, entries: Object.freeze([]), localAutosaveCount: 0 });
function copySnapshot(input: VersionHistorySnapshot): VersionHistorySnapshot {
  return Object.freeze({
    scopeKey: String(input.scopeKey || ''), open: input.open === true, selectedId: String(input.selectedId || 'current'),
    previewEntryId: String(input.previewEntryId || ''), mutationBusy: input.mutationBusy === true,
    localAutosaveCount: Math.max(0, Number(input.localAutosaveCount) || 0),
    entries: Object.freeze(input.entries.map(entry => Object.freeze({ id: String(entry.id), kind: entry.kind, title: String(entry.title || ''), description: String(entry.description || ''), displayTitle: String(entry.displayTitle || ''), displayMeta: String(entry.displayMeta || ''), serverOwned: entry.serverOwned === true }))),
  });
}
export function createVersionHistoryStore() {
  let engine: VersionHistoryEngine | null = null, epoch = 0, dialogGeneration = 0, serialized = '';
  return createStore<State>()((set, get) => {
    const focus = (target: FocusTarget, id = '') => ({ sequence: get().focus.sequence + 1, target, id });
    const entry = (id: string) => get().snapshot.entries.find(row => row.id === id);
    const context = () => ({ engine, epoch, scopeKey: get().snapshot.scopeKey });
    const same = (owner: ReturnType<typeof context>) => owner.engine === engine && owner.epoch === epoch && owner.scopeKey === get().snapshot.scopeKey;
    function publish() {
      if (!engine) return;
      const snapshot = copySnapshot(engine.snapshot()), next = JSON.stringify(snapshot), current = get();
      if (next === serialized) return;
      serialized = next;
      const retired = current.snapshot.scopeKey !== snapshot.scopeKey || current.snapshot.open && !snapshot.open;
      if (retired) { epoch++; dialogGeneration++; }
      const rowRemoved = current.rowMenuId && !snapshot.entries.some(row => row.id === current.rowMenuId);
      set({ snapshot, ...(retired ? { menu: '', rowMenuId: '', dialog: null } : rowRemoved ? { menu: '', rowMenuId: '' } : {}) });
    }
    function menuIndices() {
      return get().menu === 'filter' ? [0, 1, 2] : get().menu === 'row'
        ? versionHistoryActions.flatMap((action, index) => historyActionEnabled(action.id, entry(get().rowMenuId)) ? [index] : []) : [];
    }
    return {
      ready: false, snapshot: empty, filter: 'all', showAutosaves: true, autosavesExpanded: true, visibleAutosaveLimit: 30,
      menu: '', rowMenuId: '', menuIndex: 0, dialog: null, focus: { sequence: 0, target: 'add', id: '' },
      connect(next) {
        engine = next; epoch++; dialogGeneration++; serialized = '';
        set({ ready: true, snapshot: empty, filter: 'all', showAutosaves: true, autosavesExpanded: true, visibleAutosaveLimit: 30, menu: '', rowMenuId: '', menuIndex: 0, dialog: null, focus: { sequence: 0, target: 'add', id: '' } }); publish();
      },
      publish,
      addVersion() { if (!engine) return; publish(); if (!get().snapshot.open) engine.open(); publish(); get().openDialog('add'); },
      closeHistory() {
        if (!engine || !get().snapshot.open) return;
        get().closeDialog(); get().closeMenus(); engine.close({ focusTrigger: true }); publish();
        // The first close while previewing restores Current; the engine decides
        // when the inspector can actually leave version history.
        if (get().snapshot.open) set({ focus: focus('close') });
      },
      select(entryId, restoreFocus = false) {
        if (!engine || !get().snapshot.open) return;
        const owner = context(); publish(); if (!same(owner) || !get().snapshot.open || !entry(entryId)) return;
        get().closeMenus();
        if (engine.preview(entryId)) { publish(); if (same(owner) && restoreFocus) set({ focus: focus('row', get().snapshot.selectedId) }); }
      },
      toggleFilterMenu() {
        if (!engine || !get().snapshot.open) return;
        if (get().menu === 'filter') { get().closeMenus(true); return; }
        set({ menu: 'filter', rowMenuId: '', menuIndex: 0, focus: focus('menu-item') });
      },
      openRowMenu(entryId) {
        if (!engine || !get().snapshot.open) return;
        const owner = context(); publish(); if (!same(owner) || !get().snapshot.open || !entry(entryId) || entry(entryId)?.kind === 'current') return;
        get().closeMenus();
        if (!engine.preview(entryId)) return;
        publish(); if (!same(owner) || !get().snapshot.open || !entry(entryId)) return;
        set({ menu: 'row', rowMenuId: entryId, menuIndex: 0, focus: focus('menu-item') });
      },
      closeMenus(restoreFocus = false) {
        const current = get(); if (!current.menu) return;
        set({ menu: '', rowMenuId: '', ...(restoreFocus ? { focus: focus(current.menu === 'filter' ? 'filter-trigger' : 'row-trigger', current.rowMenuId) } : {}) });
      },
      navigateMenu(key) {
        const indices = menuIndices(); if (!indices.length) return;
        const current = indices.indexOf(get().menuIndex), next = key === 'Home' ? 0 : key === 'End' ? indices.length - 1
          : key === 'ArrowDown' ? (current + 1) % indices.length : (current + indices.length - 1) % indices.length;
        set({ menuIndex: indices[next]!, focus: focus('menu-item') });
      },
      focusMenuItem(index) { if (menuIndices().includes(index) && get().menuIndex !== index) set({ menuIndex: index }); },
      chooseFilter(value) {
        if (get().menu !== 'filter') return;
        // Preserve the existing Only yours indicator; ownership filtering is a
        // separate server feature and is not inferred from display names.
        set(value === 'autosaves' ? { showAutosaves: !get().showAutosaves } : { filter: value }); get().closeMenus(true);
      },
      toggleAutosaves() { if (get().snapshot.open) set({ autosavesExpanded: !get().autosavesExpanded }); },
      showOlder() {
        if (!engine || !get().snapshot.open) return;
        publish(); if (get().visibleAutosaveLimit < get().snapshot.localAutosaveCount) set({ visibleAutosaveLimit: get().visibleAutosaveLimit + 30 });
        else engine.showHint('No older local versions are available.', 1600);
      },
      async runAction(action) {
        if (!engine || get().menu !== 'row' || !versionHistoryActions.some(item => item.id === action)) return;
        const owner = context(), entryId = get().rowMenuId; publish();
        if (!same(owner) || !historyActionEnabled(action, entry(entryId))) return;
        get().closeMenus();
        try { await engine.runAction(action, entryId); if (same(owner)) publish(); }
        catch { if (same(owner)) { publish(); if (same(owner)) engine.showHint('Could not update version history.', 2000); } }
      },
      openDialog(mode = 'add', entryId = '') {
        if (!engine) return;
        publish(); if (!get().snapshot.open) return;
        const selected = entry(entryId); if (mode === 'edit' && !selected) return;
        get().closeMenus(); dialogGeneration++;
        set({ dialog: { generation: dialogGeneration, mode, entryId, title: mode === 'edit' && selected?.kind === 'named' ? selected.title : '', description: mode === 'edit' && selected?.kind === 'named' ? selected.description : '', operationId: mode === 'add' ? engine.createOperationId() : '', saving: false }, focus: focus('dialog-title') });
      },
      closeDialog({ focusAdd = false } = {}) {
        if (!get().dialog) return;
        dialogGeneration++; set({ dialog: null, ...(focusAdd ? { focus: focus('add') } : {}) });
      },
      editDraft(field, value) {
        const draft = get().dialog; if (!draft) return;
        set({ dialog: { ...draft, [field]: value.slice(0, field === 'title' ? 120 : 1000) } });
      },
      async saveDialog() {
        if (!engine) return false;
        publish(); const draft = get().dialog;
        if (!draft || draft.saving || get().snapshot.mutationBusy || !draft.title.trim()) return false;
        const owner = context(), generation = draft.generation;
        const current = () => same(owner) && get().dialog?.generation === generation;
        const request: VersionHistorySubmission = Object.freeze({ mode: draft.mode, entryId: draft.entryId, title: draft.title.trim(), description: draft.description.trim(), operationId: draft.operationId });
        set({ dialog: { ...draft, saving: true } });
        try {
          const saved = await engine.save(request); if (!current()) return false;
          publish(); if (!current()) return false;
          if (saved) get().closeDialog({ focusAdd: true }); return saved;
        } catch { if (current()) { publish(); if (current()) engine.showHint('Could not update version history.', 2200); } return false; }
        finally { if (current()) set({ dialog: { ...get().dialog!, saving: false } }); }
      },
    };
  });
}
export const versionHistoryStore = createVersionHistoryStore();
