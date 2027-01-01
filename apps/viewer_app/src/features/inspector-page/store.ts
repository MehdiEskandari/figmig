import { createStore } from 'zustand/vanilla';
import type { PageCommand, PageEngine, PageMenu, PageOperation, PageSnapshot } from './types';

export interface PageState {
  token: string | null;
  snapshot: PageSnapshot | null;
  menu: PageMenu | null;
  catalogScope: string;
  expandedStyleFolders: readonly string[];
  selectedTextStyle: string;
  agentsDismissed: boolean;
  connect(engine: PageEngine): void;
  disconnect(): void;
  publish(): void;
  command(token: string, command: PageCommand, anchor?: HTMLElement): boolean;
  toggleStyleFolder(token: string, folderKey: string): boolean;
  selectTextStyle(token: string, styleId: string): boolean;
  dismissAgents(token: string): boolean;
  openBackground(token: string, anchor?: HTMLElement): boolean;
  openMenu(token: string, menu: PageMenu): boolean;
  closeMenu(token: string): boolean;
  cancelInteractions(): void;
}
type Lease = { token: string; engine: PageEngine; abort: AbortController; released: boolean };

/** Zustand owns only UI presentation and menu intent. Canonical Page/catalog
 * records, DOM anchors, history and render state never enter this store. */
export function createInspectorPageStore(report: (error: unknown) => void = error => console.warn('Page interaction failed', error)) {
  let engine: PageEngine | null = null, active: Lease | null = null, busy = false, reading = false, needsPublish = false;
  const retired = new Set<Lease>();
  function current(lease: Lease) {
    if (active !== lease || engine !== lease.engine || lease.abort.signal.aborted || lease.released) return false;
    try { return lease.engine.isCurrent(lease.token) && active === lease && engine === lease.engine && !lease.abort.signal.aborted; }
    catch (error) { report(error);return false; }
  }
  const operation = (lease: Lease, anchor?: HTMLElement): PageOperation => ({ sectionToken: lease.token, signal: lease.abort.signal, anchor, isCurrent: () => current(lease) });
  function cleanup() {
    if (busy || reading) return;
    for (const lease of retired) {
      retired.delete(lease);if (lease.released) continue;lease.released = true;
      try { lease.engine.release(lease.token); } catch (error) { report(error); }
    }
  }
  function drop(lease: Lease) {
    if (active === lease) { active = null;store.setState({ token: null, snapshot: null, menu: null }); }
    lease.abort.abort();retired.add(lease);cleanup();
  }
  function own(token: string) {
    const lease = active;if (!lease || lease.token !== token) return null;
    if (!current(lease)) { drop(lease);return null; }return lease;
  }
  function run(token: string, action: (lease: Lease) => boolean) {
    if (busy || reading) return false;
    const lease = own(token);if (!lease) return false;busy = true;
    try { return action(lease) && current(lease); }
    catch (error) { report(error);drop(lease);return false; }
    finally { busy = false;cleanup();store.getState().publish(); }
  }
  const store = createStore<PageState>((set, get) => ({
    token: null, snapshot: null, menu: null, catalogScope: '', expandedStyleFolders: [], selectedTextStyle: '', agentsDismissed: false,
    connect(next) { if (active) drop(active);engine = next;get().publish(); },
    disconnect() { engine = null;if (active) drop(active);set({ token: null, snapshot: null, menu: null,
      catalogScope: '', expandedStyleFolders: [], selectedTextStyle: '', agentsDismissed: false });cleanup(); },
    publish() {
      if (busy || reading) { needsPublish = true;return; }reading = true;needsPublish = false;
      try {
        if (active && !current(active)) drop(active);
        if (!active && engine) {
          const capturedEngine = engine, token = capturedEngine.capture();
          if (token) {
            const lease = { token, engine: capturedEngine, abort: new AbortController(), released: false };
            if (engine !== capturedEngine) { lease.abort.abort();retired.add(lease); }
            else { active = lease;if (!current(lease)) drop(lease); }
          }
        }
        const lease = active;
        if (!lease) { set({ token: null, snapshot: null, menu: null });return; }
        const snapshot = lease.engine.read(lease.token);
        if (!snapshot || !current(lease)) { drop(lease);return; }
        const previous = get(), sameCatalog = previous.catalogScope === snapshot.catalogScope;
        const rows = snapshot.styleGroups.flatMap(group => group.rows), folders = new Set(rows.map(row => row.folderKey).filter(Boolean));
        set({ token: lease.token, snapshot, catalogScope: snapshot.catalogScope,
          expandedStyleFolders: sameCatalog ? previous.expandedStyleFolders.filter(key => folders.has(key)) : [],
          selectedTextStyle: sameCatalog && rows.some(row => !row.folderKey && row.kind === 'text' && row.id === previous.selectedTextStyle) ? previous.selectedTextStyle : '',
          agentsDismissed: sameCatalog && previous.agentsDismissed });
      } catch (error) { report(error);if (active) drop(active); }
      finally { reading = false;cleanup();if (needsPublish) get().publish(); }
    },
    command(token, command, anchor) { return run(token, lease => {
      const accepted = lease.engine.execute(token, Object.freeze({ ...command }), operation(lease, anchor));
      if (accepted && current(lease)) set({ menu: null });return accepted;
    }); },
    toggleStyleFolder(token, folderKey) { return run(token, () => {
      if (!get().snapshot?.styleGroups.some(group => group.rows.some(row => row.folderKey === folderKey && !!folderKey))) return false;
      set(state => ({ expandedStyleFolders: state.expandedStyleFolders.includes(folderKey)
        ? state.expandedStyleFolders.filter(key => key !== folderKey) : [...state.expandedStyleFolders, folderKey] }));return true;
    }); },
    selectTextStyle(token, styleId) { return run(token, () => {
      if (!get().snapshot?.styleGroups.some(group => group.rows.some(row => !row.folderKey && row.kind === 'text' && row.id === styleId))) return false;
      set({ selectedTextStyle: styleId });return true;
    }); },
    dismissAgents(token) { return run(token, () => { set({ agentsDismissed: true });return true; }); },
    openBackground(token, anchor) { return run(token, lease => {
      set({ menu: null });return current(lease) && lease.engine.openBackground(token, operation(lease, anchor));
    }); },
    openMenu(token, menu) { return run(token, lease => {
      if (menu.kind === 'modes' && !get().snapshot?.collections.some(collection => collection.id === menu.collectionId)) return false;
      if (!lease.engine.closeTransient(token, operation(lease)) || !current(lease)) return false;
      set({ menu: Object.freeze({ ...menu }) });return current(lease);
    }); },
    closeMenu(token) { if (!own(token)) return false;set({ menu: null });return true; },
    cancelInteractions() { set({ menu: null }); },
  }));
  return store;
}
