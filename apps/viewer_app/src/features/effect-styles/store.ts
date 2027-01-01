import { createStore } from 'zustand/vanilla';
import type { EffectStylesEngine, EffectStylesIntent, EffectStylesOperation, EffectStylesSnapshot } from './types';
type Metadata = { name: string; description: string };
export type EffectStyleForm = ({ kind: 'create'; expanded: boolean; addOpen: boolean } | { kind: 'edit'; styleId: string }) & Metadata;
export interface EffectStylesState {
  token: string | null; snapshot: EffectStylesSnapshot | null; search: string; form: EffectStyleForm | null; childIndex: number | null;
  connect(engine: EffectStylesEngine): void; disconnect(): void; open(): boolean; close(): void; publish(): void;
  library(): boolean;
  query(value: string): void; create(): boolean; edit(styleId: string): boolean; closeForm(): void;
  draft(field: keyof Metadata, value: string): void; options(): void; addMenu(): void;
  command(intent: EffectStylesIntent): boolean; commitField(field: keyof Metadata): boolean; armChild(index: number): boolean;
  place(kind: 'picker' | 'create' | 'edit', rect: DOMRect): ReturnType<EffectStylesEngine['place']>;
}
type Lease = { token: string; engine: EffectStylesEngine; abort: AbortController };
export function createEffectStylesStore(report: (error: unknown) => void = error => console.warn('Effect styles operation failed', error)) {
  let engine: EffectStylesEngine | null = null, active: Lease | null = null, busy = false, reading = false;
  const current = (lease: Lease) => active === lease && engine === lease.engine && !lease.abort.signal.aborted && lease.engine.isCurrent(lease.token);
  const operation = (lease: Lease): EffectStylesOperation => ({ token: lease.token, signal: lease.abort.signal, isCurrent: () => current(lease) });
  function drop() {
    const lease = active;active = null;
    store.setState({ token: null, snapshot: null, form: null, childIndex: null, search: '' });
    if (lease) { lease.abort.abort();try { lease.engine.release(lease.token); } catch (error) { report(error); } }
  }
  function run(action: (lease: Lease) => boolean) {
    if (busy || reading || !active) return false;
    const lease = active;busy = true;
    try { if (!current(lease)) { drop();return false; }return action(lease) && (!active || active === lease && current(lease)); }
    catch (error) { report(error);if (active === lease) drop();return false; }
    finally { busy = false;store.getState().publish(); }
  }
  const store = createStore<EffectStylesState>((set, get) => ({
    token: null, snapshot: null, search: '', form: null, childIndex: null,
    connect(next) { drop();engine = next; }, disconnect() { drop();engine = null; },
    open() {
      if (active) { drop();return true; }
      if (!engine) return false;
      try {
        const captured = engine, token = captured.capture();if (!token) return false;
        if (engine !== captured) { captured.release(token);return false; }
        active = { token, engine: captured, abort: new AbortController() };get().publish();return get().token === token;
      } catch (error) { report(error);drop();return false; }
    },
    close: drop,
    library() { return run(lease => lease.engine.library(lease.token)); },
    publish() {
      if (busy || reading || !active) return;reading = true;const lease = active;
      try {
        if (!current(lease)) { drop();return; }
        const form = get().form, snapshot = lease.engine.read(lease.token, form?.kind === 'edit' ? form.styleId : null);
        if (!snapshot || !current(lease)) { drop();return; }
        set({ token: lease.token, snapshot, form: form?.kind === 'edit' && !snapshot.editor ? null : form });
      } catch (error) { report(error);if (active === lease) drop(); }
      finally { reading = false; }
    },
    query(search) { if (active && current(active)) set({ search }); },
    create() { return run(() => { if (!get().snapshot?.canCreate) return false;
      set({ form: { kind: 'create', name: '', description: '', expanded: false, addOpen: false }, childIndex: null });return true; }); },
    edit(styleId) { return run(lease => {
      if (!get().snapshot?.styles.some(style => style.id === styleId)) return false;
      const editor = lease.engine.read(lease.token, styleId)?.editor;if (!editor) return false;
      set({ form: { kind: 'edit', styleId, name: editor.name, description: editor.description }, childIndex: null });return true;
    }); },
    closeForm() { run(lease => {
      if (!lease.engine.armChild(lease.token, null, operation(lease))) return false;
      set({ form: null, childIndex: null });return true;
    }); },
    draft(field, value) { const form = get().form;if (form && active && current(active)) set({ form: { ...form, [field]: value } }); },
    options() { const form = get().form;if (form?.kind === 'create') set({ form: { ...form, expanded: !form.expanded, addOpen: false } }); },
    addMenu() { const form = get().form;if (form?.kind === 'create') set({ form: { ...form, addOpen: !form.addOpen } }); },
    command(intent) { return run(lease => {
      if (!lease.engine.execute(lease.token, intent, operation(lease)) || !current(lease)) return false;
      if (intent.kind === 'apply' || intent.kind === 'create') drop();
      else if (intent.kind === 'delete') set({ form: null, childIndex: null });
      else { const form = get().form;if (form?.kind === 'create') set({ form: { ...form, addOpen: false }, childIndex: null }); }
      return true;
    }); },
    commitField(field) {
      const form = get().form;if (form?.kind !== 'edit') return false;
      return get().command({ kind: 'edit-field', styleId: form.styleId, field, value: form[field] });
    },
    armChild(index) { return run(lease => {
      if (get().form?.kind !== 'create' || !lease.engine.armChild(lease.token, index, operation(lease))) return false;
      set({ childIndex: index });return true;
    }); },
    place(kind, rect) {
      const lease = active, form = get().form;if (!lease || !current(lease)) return null;
      try { return lease.engine.place(lease.token, kind, rect, form?.kind === 'create' && form.expanded, form?.kind === 'edit' ? form.styleId : null); }
      catch (error) { report(error);drop();return null; }
    },
  }));
  return store;
}
