import { createStore } from 'zustand/vanilla';
import type { GuideCommand, GuideField, GuideMenu, GuideOperation, GuideTarget, GuideVariableCreation, GuideVariableCreateError, GuidesEngine, GuidesSnapshot } from './types';

interface GuideEdit { readonly id: number; readonly gesture: string; readonly target: GuideTarget; readonly draft: string; readonly invalid: boolean; readonly composing: boolean; readonly changed: boolean }
export interface GuideVariableForm extends GuideVariableCreation { readonly menuOpen: boolean; readonly composing: boolean; readonly error: GuideVariableCreateError | null }
export interface GuidesState {
  token: string | null; snapshot: GuidesSnapshot | null; edit: GuideEdit | null; menu: GuideMenu | null; expanded: boolean; query: string;
  variableCreation: GuideVariableForm | null;
  menuPositions: Readonly<Record<number, Readonly<{ left: number; top: number }>>>;
  variableMenuPositions: Readonly<Record<string, Readonly<{ left: number; top: number }>>>;
  connect(engine: GuidesEngine): void; disconnect(): void; publish(): void;
  command(token: string, command: GuideCommand): boolean;
  begin(token: string, target: GuideTarget): number | null;
  input(token: string, id: number, draft: string, composing?: boolean): boolean;
  finish(token: string, id: number, reason: 'enter' | 'blur' | 'cancel'): boolean;
  openMenu(token: string, menu: GuideMenu): boolean; closeMenu(token: string, parent?: boolean): boolean;
  toggle(token: string): void; search(token: string, query: string): void;
  moveMenu(token: string, menu: GuideMenu, left: number, top: number, carrier?: 'settings' | 'variables'): boolean;
  place(token: string, menu: GuideMenu, rect: DOMRect): ReturnType<GuidesEngine['placeMenu']>;
  openNative(token: string, kind: 'color', index: number, field: GuideField | null, anchor: HTMLElement): boolean;
  openVariableCreation(token: string, index: number, field: GuideField): boolean;
  variableInput(token: string, id: string, field: 'name' | 'value' | 'collectionId', value: string, composing?: boolean): boolean;
  variableCollectionMenu(token: string, id: string, open: boolean): boolean;
  commitVariableCreation(token: string, id: string): boolean;
  closeVariableCreation(token: string, id: string): boolean;
  cancelInteractions(): void;
}
type Lease = { token: string; engine: GuidesEngine; abort: AbortController; released: boolean };
export function createInspectorGuidesStore(report: (error: unknown) => void = error => console.warn('Layout guides interaction failed', error)) {
  let engine: GuidesEngine | null = null, active: Lease | null = null, busy = false, reading = false, pending = false, sequence = 0;
  const retired = new Set<Lease>();
  const current = (lease: Lease) => active === lease && engine === lease.engine && !lease.released && !lease.abort.signal.aborted && lease.engine.isCurrent(lease.token);
  const operation = (lease: Lease): GuideOperation => ({ sectionToken: lease.token, signal: lease.abort.signal, isCurrent: () => current(lease) });
  function cleanup() {
    if (busy || reading) return;
    for (const lease of retired) { retired.delete(lease);if (lease.released) continue;lease.released = true;
      try { lease.engine.release(lease.token); } catch (error) { report(error); } }
  }
  function drop(lease: Lease) {
    if (active === lease) { closeCreation(lease);active = null;store.setState({ token: null, snapshot: null, edit: null, menu: null, query: '', menuPositions: {}, variableMenuPositions: {} }); }
    lease.abort.abort();retired.add(lease);cleanup();
  }
  function closeCreation(lease: Lease) {
    const held = store.getState().variableCreation;
    if (!held || store.getState().token !== lease.token) return;
    store.setState({ variableCreation: null });lease.engine.closeVariableCreation(lease.token, held.id);
  }
  function own(token: string) { const lease = active;if (!lease || lease.token !== token) return null;
    if (!current(lease)) { drop(lease);return null; }return lease; }
  function run<T>(token: string, rejected: T, action: (lease: Lease) => T): T {
    if (busy || reading) return rejected;let lease: Lease | null = null;
    try { lease = own(token);if (!lease) return rejected;busy = true;return action(lease); }
    catch (error) { report(error);if (lease) drop(lease);return rejected; }
    finally { busy = false;cleanup();store.getState().publish(); }
  }
  const store = createStore<GuidesState>((set, get) => ({
    token: null, snapshot: null, edit: null, menu: null, expanded: false, query: '', variableCreation: null, menuPositions: {}, variableMenuPositions: {},
    connect(next) { if (active) drop(active);engine = next;get().publish(); },
    disconnect() { engine = null;if (active) drop(active);cleanup(); },
    publish() {
      if (busy || reading) { pending = true;return; }reading = true;pending = false;
      try {
        if (active && !current(active)) drop(active);
        if (!active && engine) {
          const captured = engine, token = captured.capture();
          if (token) { const lease = { token, engine: captured, abort: new AbortController(), released: false };
            if (engine !== captured) { lease.abort.abort();retired.add(lease); }else active = lease; }
        }
        const lease = active;if (!lease) return;
        const snapshot = lease.engine.read(lease.token);if (!snapshot || !current(lease)) { drop(lease);return; }
        const creation = get().variableCreation;
        if (creation && !lease.engine.isVariableCreationCurrent(lease.token, creation.id, operation(lease))) closeCreation(lease);
        const menu = get().menu;
        set({ token: lease.token, snapshot, menu: menu && menu.kind !== 'styles' && !snapshot.rows[menu.index] ? null : menu });
      } catch (error) { report(error);if (active) drop(active); }
      finally { reading = false;cleanup();if (pending) queueMicrotask(() => get().publish()); }
    },
    command(token, command) {
      if (!get().snapshot?.editable) return false;
      if (get().edit && !get().finish(token, get().edit!.id, 'blur')) return false;
      return run(token, false, lease => {
        closeCreation(lease);
        if (!lease.engine.execute(token, command, operation(lease)) || !current(lease)) return false;
        const previous = get().menu;
        const menu = command.kind === 'add' ? { kind: 'settings' as const, index: 0 }
          : previous?.parent && ['type', 'alignment'].includes(command.kind) ? { kind: 'settings' as const, index: previous.index } : null;
        set({ menu, query: '', ...(command.kind === 'add' ? { expanded: true } : {}) });return true;
      });
    },
    begin(token, target) {
      const held = get().edit;
      if (held?.target.index === target.index && held.target.field === target.field) return held.id;
      if (held && !get().finish(token, held.id, 'blur')) return null;
      if (!get().snapshot?.editable) return null;
      return run(token, null, lease => {
        closeCreation(lease);
        const gesture = lease.engine.begin(token, target, operation(lease));if (!gesture || !current(lease)) return null;
        const id = ++sequence;set({ edit: { id, gesture, target: { ...target }, draft: get().snapshot?.rows[target.index]?.fields[target.field].value || '', invalid: false, composing: false, changed: false } });return id;
      });
    },
    input(token, id, draft, composing = false) {
      const edit = get().edit;if (get().token !== token || edit?.id !== id) return false;
      return run(token, false, lease => {
        set({ edit: { ...edit, draft, composing, invalid: false, changed: true } });if (composing) return true;
        const parsed = lease.engine.parse(token, edit.target, draft, operation(lease));
        if (parsed === null) { set({ edit: { ...edit, draft, composing, invalid: true, changed: true } });return true; }
        return lease.engine.preview(token, edit.gesture, parsed, operation(lease)) && current(lease);
      });
    },
    finish(token, id, reason) {
      const edit = get().edit;if (get().token !== token || edit?.id !== id || edit.composing && reason !== 'cancel') return false;
      return run(token, false, lease => {
        const parsed = reason === 'cancel' ? null : lease.engine.parse(token, edit.target, edit.draft, operation(lease));
        if (parsed === null && reason === 'enter' && edit.changed) { set({ edit: { ...edit, invalid: true } });return false; }
        const phase = parsed === null || !edit.changed ? 'cancel' : 'commit';
        if (!lease.engine.finish(token, edit.gesture, phase, operation(lease)) || !current(lease)) return false;
        set({ edit: null });return true;
      });
    },
    openMenu(token, menu) {
      if (get().edit && !get().finish(token, get().edit!.id, 'blur')) return false;
      return run(token, false, lease => {
        closeCreation(lease);
        const snapshot = lease.engine.read(token);if (!snapshot || menu.kind !== 'styles' && !snapshot.rows[menu.index]) return false;
        set({ menu, query: '' });return true;
      });
    },
    closeMenu(token, parent = false) {
      if (get().edit && !get().finish(token, get().edit!.id, 'blur')) return false;
      return run(token, false, lease => {
        closeCreation(lease);
        const held = get().menu;set({ menu: parent && held ? { kind: 'settings', index: held.index } : null, query: '' });return true;
      });
    },
    toggle(token) { run(token, false, () => { set({ expanded: !get().expanded });return true; }); },
    search(token, query) { run(token, false, () => { set({ query });return true; }); },
    moveMenu(token, menu, left, top, carrier = 'settings') { return run(token, false, () => {
      if (get().menu !== menu || ![left, top].every(Number.isFinite)) return false;
      if (carrier === 'variables') {
        if (menu.kind !== 'variables' || !menu.field) return false;
        set({ variableMenuPositions: { ...get().variableMenuPositions, [`${menu.index}:${menu.field}`]: { left, top } } });
      } else set({ menuPositions: { ...get().menuPositions, [menu.index]: { left, top } } });
      return true;
    }); },
    place(token, menu, rect) { return run(token, null, lease => lease.engine.placeMenu(token, menu, rect, operation(lease))); },
    openNative(token, kind, index, field, anchor) { return run(token, false, lease => {
      closeCreation(lease);return lease.engine.openNative(token, kind, index, field, anchor, operation(lease));
    }); },
    openVariableCreation(token, index, field) {
      if (!get().snapshot?.editable || get().edit && !get().finish(token, get().edit!.id, 'blur')) return false;
      return run(token, false, lease => {
        closeCreation(lease);
        const creation = lease.engine.openVariableCreation(token, index, field, operation(lease));
        if (!creation || !current(lease)) return false;
        set({ variableCreation: { ...creation, menuOpen: false, composing: false, error: null } });return true;
      });
    },
    variableInput(token, id, field, value, composing = false) { return run(token, false, lease => {
      const held = get().variableCreation;
      if (!held || held.id !== id || !lease.engine.isVariableCreationCurrent(token, id, operation(lease))
        || field === 'collectionId' && !held.collections.some(row => row.id === value)) return false;
      set({ variableCreation: { ...held, [field]: value, composing, error: null,
        ...(field === 'collectionId' ? { menuOpen: false } : {}) } });return true;
    }); },
    variableCollectionMenu(token, id, open) { return run(token, false, lease => {
      const held = get().variableCreation;
      if (!held || held.id !== id || !lease.engine.isVariableCreationCurrent(token, id, operation(lease))) return false;
      set({ variableCreation: { ...held, menuOpen: open } });return true;
    }); },
    commitVariableCreation(token, id) { return run(token, false, lease => {
      const held = get().variableCreation;if (!held || held.id !== id || held.composing) return false;
      const result = lease.engine.commitVariableCreation(token, id,
        { name: held.name, value: held.value, collectionId: held.collectionId }, operation(lease));
      if (!result.accepted || !current(lease)) {
        if (get().variableCreation?.id === id) set({ variableCreation: { ...held, error: result.error || 'retired' } });return false;
      }
      closeCreation(lease);return true;
    }); },
    closeVariableCreation(token, id) { return run(token, false, lease => {
      if (get().variableCreation?.id !== id) return false;closeCreation(lease);return true;
    }); },
    cancelInteractions() {
      const lease = active, edit = get().edit;
      if (lease && edit) run(lease.token, false, captured => captured.engine.finish(captured.token, edit.gesture, 'cancel', operation(captured)));
      if (active) drop(active);set({ edit: null, menu: null, query: '' });cleanup();
    },
  }));
  return store;
}
