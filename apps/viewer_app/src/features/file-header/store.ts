import { createStore } from 'zustand/vanilla';
import type { FileHeaderEngine, FileHeaderSnapshot, FileRenameCloseOptions } from './types';

const emptySnapshot: FileHeaderSnapshot = Object.freeze({
  contextKey: '', fileName: 'Drafts', displayName: 'Drafts', branchId: '', headerVisible: true,
  minimized: false, canRename: false, missingFontsCount: 0, missingFontsOpen: false,
  offline: Object.freeze({ visible: false, message: '' }),
});
function detachedSnapshot(source: FileHeaderSnapshot): FileHeaderSnapshot {
  return Object.freeze({ ...source, offline: Object.freeze({ ...source.offline }) });
}
function sameSnapshot(a: FileHeaderSnapshot, b: FileHeaderSnapshot) {
  return a.contextKey === b.contextKey && a.fileName === b.fileName && a.displayName === b.displayName
    && a.branchId === b.branchId && a.headerVisible === b.headerVisible && a.minimized === b.minimized
    && a.canRename === b.canRename && a.missingFontsCount === b.missingFontsCount && a.missingFontsOpen === b.missingFontsOpen
    && a.offline.visible === b.offline.visible && a.offline.message === b.offline.message;
}
interface State {
  ready: boolean;
  snapshot: FileHeaderSnapshot;
  renaming: boolean;
  draft: string;
  renameSession: number;
  focus: Readonly<{ sequence: number; target: 'input' | 'title' }>;
  connect(engine: FileHeaderEngine): void;
  publish(): void;
  beginRename(): void;
  setDraft(value: string, session?: number): void;
  commitRename(options?: FileRenameCloseOptions): void;
  cancelRename(options?: FileRenameCloseOptions): void;
  setMinimized(value: boolean): void;
  toggleMinimized(): void;
  openMissingFonts(): void;
}
export function createFileHeaderStore() {
  let engine: FileHeaderEngine | null = null;
  return createStore<State>()((set, get) => {
    const focus = (target: 'input' | 'title') => Object.freeze({ sequence: get().focus.sequence + 1, target });
    const allowed = (snapshot: FileHeaderSnapshot) => snapshot.headerVisible && !snapshot.minimized && snapshot.canRename;
    const validSession = (session?: number) => session === undefined || session === get().renameSession;
    function publish() {
      if (!engine) return;
      const snapshot = detachedSnapshot(engine.snapshot()), previous = get();
      const retire = snapshot.contextKey !== previous.snapshot.contextKey || !allowed(snapshot) || !!snapshot.branchId;
      const changed = !sameSnapshot(previous.snapshot, snapshot);
      if (!changed && !(retire && previous.renaming)) return;
      set({ ...(changed ? { snapshot } : {}), ...(retire ? { renaming: false, draft: '', renameSession: previous.renameSession + (previous.renaming ? 1 : 0) } : {}) });
      if (retire && previous.renaming) engine.renameStateChanged();
    }
    return {
      ready: false, snapshot: emptySnapshot, renaming: false, draft: '', renameSession: 0,
      focus: Object.freeze({ sequence: 0, target: 'input' }),
      connect(next) {
        const wasRenaming = get().renaming;
        engine = next;
        set({ ready: true, snapshot: detachedSnapshot(next.snapshot()), renaming: false, draft: '', renameSession: get().renameSession + 1 });
        if (wasRenaming) next.renameStateChanged();
      },
      publish,
      beginRename() {
        if (!engine) return;
        publish();
        if (!allowed(get().snapshot) || get().renaming) return;
        const host = engine, context = get().snapshot.contextKey;
        host.closeOtherMenus(); publish();
        if (engine !== host || get().snapshot.contextKey !== context || !allowed(get().snapshot)) return;
        if (get().snapshot.branchId) { host.renameBranch(get().snapshot.branchId); return; }
        set({ renaming: true, draft: get().snapshot.fileName, renameSession: get().renameSession + 1, focus: focus('input') });
        host.renameStateChanged();
      },
      setDraft(draft, session) {
        if (!get().renaming || !validSession(session)) return;
        publish();
        if (get().renaming && validSession(session)) set({ draft });
      },
      commitRename({ focusTrigger = false, session } = {}) {
        if (!engine || !get().renaming || !validSession(session)) return;
        publish();
        if (!get().renaming || !validSession(session)) return;
        const host = engine, context = get().snapshot.contextKey, ticket = get().renameSession;
        const name = get().draft.trim() || get().snapshot.fileName;
        // Close before calling the engine: hiding/focusing the input can fire
        // blur synchronously, and it must not issue the same mutation twice.
        set({ renaming: false, draft: '', ...(focusTrigger ? { focus: focus('title') } : {}) });
        host.renameStateChanged();
        publish();
        if (engine !== host || get().snapshot.contextKey !== context || get().renameSession !== ticket || !allowed(get().snapshot) || get().snapshot.branchId) return;
        host.commitFileName(name, context); publish();
      },
      cancelRename({ focusTrigger = false, session } = {}) {
        if (!get().renaming || !validSession(session)) return;
        set({ renaming: false, draft: '', ...(focusTrigger ? { focus: focus('title') } : {}) });
        engine?.renameStateChanged();
      },
      setMinimized(value) {
        if (!engine) return;
        publish(); get().cancelRename();
        engine.setMinimized(value, { focusTrigger: true }); publish();
      },
      toggleMinimized() { publish(); get().setMinimized(!get().snapshot.minimized); },
      openMissingFonts() { if (engine) { publish(); engine.openMissingFonts(); publish(); } },
    };
  });
}
export const fileHeaderStore = createFileHeaderStore();
