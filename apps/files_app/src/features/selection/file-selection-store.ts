import { createStore } from 'zustand/vanilla';
export interface FileSelectionContext { key: string; active: boolean; loading: boolean; ids: readonly string[] }
export interface FileSelectionHost { context(): FileSelectionContext; changed(): void; open(id: string): void }
export interface FileSelectionState {
  scope: string; ids: readonly string[]; anchor: string; modifierHeld: boolean;
  sync(): void; toggle(id: string, selected?: boolean): void; range(id: string): void; all(): boolean;
  clear(notify?: boolean): void; remove(ids: readonly string[], notify?: boolean): void;
  replace(ids: readonly string[], notify?: boolean): void; modifier(held: boolean): void;
  activate(id: string, modifiers?: { shift?: boolean; toggle?: boolean; checkbox?: boolean }): void;
}
export function createFileSelectionStore(host: FileSelectionHost) {
  return createStore<FileSelectionState>()((set, get) => {
    const visible = () => { get().sync(); const value = host.context(); return value.active && !value.loading ? [...new Set(value.ids)] : []; };
    const publish = (ids: readonly string[], anchor: string) => { set({ ids, anchor }); host.changed(); };
    return {
      scope: '', ids: [], anchor: '', modifierHeld: false,
      sync() {
        const ctx = host.context(), state = get();
        if (ctx.key !== state.scope || !ctx.active) {
          if (ctx.key !== state.scope || state.ids.length || state.anchor || state.modifierHeld) set({ scope: ctx.key, ids: [], anchor: '', modifierHeld: false });
        } else if (!ctx.loading) {
          const live = new Set(ctx.ids), ids = state.ids.filter(id => live.has(id));
          if (ids.length !== state.ids.length || (state.anchor && !live.has(state.anchor))) set({ ids, anchor: live.has(state.anchor) ? state.anchor : '' });
        }
      },
      toggle(id, selected) {
        if (!visible().includes(id)) return;
        const state = get(), enabled = selected ?? !state.ids.includes(id);
        publish(enabled ? [...new Set([...state.ids, id])] : state.ids.filter(value => value !== id), id);
      },
      range(id) {
        const order = visible(), target = order.indexOf(id); if (target < 0) return;
        const state = get(), anchor = order.indexOf(state.anchor);
        const slice = anchor < 0 ? [id] : order.slice(Math.min(anchor, target), Math.max(anchor, target) + 1);
        publish([...new Set([...state.ids, ...slice])], anchor < 0 ? id : state.anchor);
      },
      all() { const ids = visible(); if (!ids.length) return false; publish(ids, ids[ids.length - 1]!); return true; },
      clear(notify = true) {
        if (!get().ids.length && !get().anchor) return;
        set({ ids: [], anchor: '' }); if (notify) host.changed();
      },
      remove(removed, notify = true) {
        const values = new Set(removed), state = get(), ids = state.ids.filter(id => !values.has(id));
        if (ids.length === state.ids.length && !values.has(state.anchor)) return;
        set({ ids, anchor: values.has(state.anchor) ? '' : state.anchor }); if (notify) host.changed();
      },
      replace(ids, notify = true) {
        const live = new Set(visible()), next = [...new Set(ids)].filter(id => live.has(id));
        set({ ids: next, anchor: next[next.length - 1] || '' }); if (notify) host.changed();
      },
      modifier(held) { get().sync(); held = held && host.context().active; if (get().modifierHeld !== held) { set({ modifierHeld: held }); host.changed(); } },
      activate(id, modifiers = {}) {
        if (!visible().includes(id)) return;
        if (modifiers.shift && get().anchor) get().range(id);
        else if (modifiers.checkbox || modifiers.toggle || get().ids.length) get().toggle(id);
        else host.open(id);
      },
    };
  });
}
