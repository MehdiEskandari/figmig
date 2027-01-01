import { createStore } from 'zustand/vanilla';
import type { ComponentDraft, ComponentInspectorEngine, ComponentInspectorSnapshot, ComponentIntent, ComponentMenu, ComponentOperation } from './types';
export interface ComponentInspectorState {
  token: string | null; snapshot: ComponentInspectorSnapshot | null; menu: ComponentMenu | null;
  draft: ComponentDraft | null; error: string; query: string; picker: 'default' | 'preferred' | null; page: string | null;
  collapsed: Readonly<Record<string, boolean>>;
  connect(engine: ComponentInspectorEngine): void; disconnect(): void; publish(): void; cancelInteractions(): void;
  command(token: string, intent: ComponentIntent, anchor?: HTMLElement): boolean;
  open(token: string, menu: ComponentMenu): boolean; close(token: string): void;
  create(token: string, type: ComponentDraft['type']): boolean;
  change(token: string, patch: Partial<ComponentDraft>): boolean; submit(token: string): boolean;
  search(token: string, value: string): void; pick(token: string, mode: 'default' | 'preferred' | null): void;
  selectPage(token: string, id: string | null): void; choose(token: string, id: string): void;
  toggle(token: string, path: string): void; hover(token: string, path: string | null): void;
}
type Lease = { token: string; engine: ComponentInspectorEngine; abort: AbortController };
export function createComponentInspectorStore(report: (error: unknown) => void = error => console.warn('Component inspector operation failed', error)) {
  let engine: ComponentInspectorEngine | null = null, active: Lease | null = null, busy = false, reading = false, pending = false;
  const current = (lease: Lease) => active === lease && engine === lease.engine && !lease.abort.signal.aborted && lease.engine.isCurrent(lease.token);
  const operation = (lease: Lease): ComponentOperation => ({ sectionToken: lease.token, signal: lease.abort.signal, isCurrent: () => current(lease) });
  function drop() { const previous = active; active = null;
    store.setState({ token: null, snapshot: null, menu: null, draft: null, query: '', picker: null, page: null, error: '', collapsed: {} });
    if (previous) { previous.abort.abort(); try { previous.engine.hover(previous.token, null); previous.engine.release(previous.token); } catch (error) { report(error); } }
  }
  function own(token: string) { if (!active || active.token !== token) return null; if (!current(active)) { drop(); return null; } return active; }
  function run<T>(token: string, rejected: T, callback: (lease: Lease) => T): T {
    if (busy || reading) return rejected; const lease = own(token); if (!lease) return rejected; busy = true;
    try { return callback(lease); } catch (error) { report(error); if (active === lease) drop(); return rejected; }
    finally { busy = false; store.getState().publish(); }
  }
  const store = createStore<ComponentInspectorState>((set, get) => ({
    token: null, snapshot: null, menu: null, draft: null, error: '', query: '', picker: null, page: null, collapsed: {},
    connect(next) { drop(); engine = next; get().publish(); }, disconnect() { drop(); engine = null; },
    publish() {
      if (busy || reading) { pending = true; return; } reading = true; pending = false;
      try {
        if (active && !current(active)) drop();
        if (!active && engine) { const captured = engine, token = captured.capture(); if (token) {
          if (captured !== engine) captured.release(token); else active = { token, engine: captured, abort: new AbortController() };
        } }
        const lease = active; if (!lease) return;
        const snapshot = lease.engine.read(lease.token); if (!snapshot || !current(lease)) { drop(); return; }
        set({ token: lease.token, snapshot });
      } catch (error) { report(error); drop(); }
      finally { reading = false; if (pending) get().publish(); }
    },
    cancelInteractions() { if (active) active.engine.hover(active.token, null); drop(); },
    command(token, intent, anchor) { return run(token, false, lease => {
      const accepted = lease.engine.execute(token, intent, operation(lease), anchor);
      if (!accepted) return false;
      if (!current(lease)) { drop(); return true; }
      if (['create', 'delete', 'select-variants', 'swap', 'action', 'variable', 'property'].includes(intent.kind)) set({ menu: null, draft: null, picker: null, query: '', page: null, error: '' });
      return true;
    }); },
    open(token, menu) { return run(token, false, () => { set({ menu: { ...menu }, draft: null, picker: null, query: '', page: null, error: '' }); return true; }); },
    close(token) { run(token, false, () => { set({ menu: null, draft: null, picker: null, query: '', page: null, error: '' }); return true; }); },
    create(token, type) { return run(token, false, lease => { const draft = lease.engine.draft(token, type); if (!draft) return false;
      set({ menu: { kind: 'create' }, draft, error: lease.engine.validate(token, draft), picker: null, page: null, query: '' }); return true;
    }); },
    change(token, patch) { return run(token, false, lease => { const previous = get().draft; if (!previous) return false;
      const draft = { ...previous, ...patch, preferredSymbolIds: [...(patch.preferredSymbolIds || previous.preferredSymbolIds)] };
      set({ draft, error: lease.engine.validate(token, draft) }); return true;
    }); },
    submit(token) { const draft = get().draft; if (!draft || get().error) return false; return get().command(token, { kind: 'create', draft }); },
    search(token, query) { if (own(token)) set({ query }); },
    pick(token, picker) { if (own(token)) set({ picker, query: '', page: null }); },
    selectPage(token, page) { if (own(token)) set({ page, query: '' }); },
    choose(token, id) { const state = get(); if (!own(token) || !state.draft || !state.picker || !state.snapshot?.pages.some(page => page.symbols.some(symbol => symbol.id === id))) return;
      if (state.picker === 'default') { get().change(token, { symbolId: id }); set({ picker: null, page: null, query: '' }); }
      else { const ids = state.draft.preferredSymbolIds; get().change(token, { preferredSymbolIds: ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id] }); }
    },
    toggle(token, path) { if (own(token)) { const initial = get().snapshot?.groups.find(group => group.path === path)?.collapsed ?? false;
      set({ collapsed: { ...get().collapsed, [path]: !(get().collapsed[path] ?? initial) } }); }
    },
    hover(token, path) { const lease = own(token); if (lease) lease.engine.hover(token, path); },
  }));
  return store;
}
