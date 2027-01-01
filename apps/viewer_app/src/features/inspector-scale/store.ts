import { createStore } from 'zustand/vanilla';
import type { ScaleCommand, ScaleEngine, ScaleField, ScaleMenu, ScaleSnapshot } from './types';

interface Edit { readonly token: string; readonly field: ScaleField; readonly draft: string; readonly dirty: boolean; readonly invalid: boolean }
export interface ScaleState {
  token: string | null; snapshot: ScaleSnapshot | null; edit: Edit | null; menu: ScaleMenu | null; tooltipEpoch: number;
  connect(engine: ScaleEngine): void; disconnect(): void; publish(): void; cancelInteractions(): void;
  begin(token: string, field: ScaleField): boolean; draft(token: string, field: ScaleField, value: string): void;
  finish(token: string, field: ScaleField, anchor: HTMLElement, reason: 'enter' | 'blur' | 'escape'): boolean;
  command(token: string, command: ScaleCommand, anchor: HTMLElement): boolean;
  openMenu(token: string, anchor: HTMLElement): boolean; closeMenu(): void; menuActive(index: number): void;
  clearTooltip(): void;
}
interface Lease { readonly engine: ScaleEngine; readonly token: string }
export function createInspectorScaleStore(report: (error: unknown) => void = console.error) {
  let engine: ScaleEngine | null = null, lease: Lease | null = null, busy = false, reading = false, requested = false;
  const current = (value: Lease) => lease === value && engine === value.engine && value.engine.isCurrent(value.token);
  function drop(value: Lease) {
    if (lease === value) { lease = null;store.setState({ token: null, snapshot: null, edit: null, menu: null }); }
    value.engine.release(value.token);
  }
  function own(token: string) { const value = lease;if (!value || value.token !== token) return null;
    if (!current(value)) { drop(value);return null; } return value; }
  const store = createStore<ScaleState>((set, get) => ({
    token: null, snapshot: null, edit: null, menu: null, tooltipEpoch: 0,
    connect(next) { if (lease) drop(lease);engine = next;get().publish(); },
    disconnect() { engine = null;if (lease) drop(lease);set({ token: null, snapshot: null, edit: null, menu: null }); },
    cancelInteractions() { set({ edit: null, menu: null, tooltipEpoch: get().tooltipEpoch + 1 }); },
    clearTooltip() { set({ tooltipEpoch: get().tooltipEpoch + 1 }); },
    publish() {
      if (busy || reading) { requested = true;return; } reading = true;requested = false;
      try {
        if (lease && !current(lease)) drop(lease);
        if (!lease && engine) {
          const captured = engine, token = captured.capture();
          if (token) { if (engine !== captured) captured.release(token);else { lease = { engine: captured, token };if (!current(lease)) drop(lease); } }
        }
        const value = lease;if (!value) return;
        const snapshot = value.engine.read(value.token);
        if (!snapshot || !current(value)) { drop(value);return; }
        set({ token: value.token, snapshot });
      } catch (error) { report(error);if (lease) drop(lease); }
      finally { reading = false;if (requested) get().publish(); }
    },
    begin(token, field) { if (busy || !own(token) || !get().snapshot?.editable) return false;
      if (get().edit?.token === token && get().edit?.field === field) return true;
      set({ edit: { token, field, draft: get().snapshot!.display[field], dirty: false, invalid: false } });return true; },
    draft(token, field, value) { if (!busy && get().begin(token, field)) set({ edit: { token, field, draft: value, dirty: true, invalid: false } }); },
    finish(token, field, anchor, reason) {
      const value = own(token), edit = get().edit;
      if (!value || !edit || edit.token !== token || edit.field !== field || busy) return false;
      if (reason === 'escape' || !edit.dirty) { if (reason !== 'enter') set({ edit: null });return true; }
      const parsed = value.engine.parse(field, edit.draft);
      if (parsed === null) { set({ edit: reason === 'blur' ? null : { ...edit, invalid: true } });return false; }
      const accepted = get().command(token, { kind: 'field', field, value: parsed }, anchor);
      if (lease === value && get().edit === edit) set({ edit: reason === 'blur' ? null : { ...edit, dirty: !accepted, invalid: !accepted } });
      return accepted;
    },
    command(token, command, anchor) {
      const value = own(token);if (!value || busy) return false;busy = true;
      try { return value.engine.execute(token, Object.freeze({ ...command }), { anchor, isCurrent: () => current(value) }) === true; }
      catch (error) { report(error);return false; }
      finally { busy = false;get().publish(); }
    },
    openMenu(token, anchor) {
      if (!own(token) || busy || !get().snapshot) return false;
      if (get().menu) { set({ menu: null });return true; }
      if (!get().command(token, { kind: 'interact' }, anchor) || !own(token)) return false;
      const rect = anchor.getBoundingClientRect(), snapshot = get().snapshot!;
      const active = snapshot.factorOptions.findIndex(value => Math.abs(snapshot.values.factor - value) < 0.0001);
      set({ menu: { left: Math.round(rect.right - 80), top: Math.round(rect.bottom + 5), active: Math.max(active, 0) } });return true;
    },
    closeMenu() { set({ menu: null }); },
    menuActive(index) { const menu = get().menu, count = get().snapshot?.factorOptions.length || 0;
      if (menu && Number.isInteger(index) && index >= 0 && index < count) set({ menu: { ...menu, active: index } }); },
  }));
  return store;
}
