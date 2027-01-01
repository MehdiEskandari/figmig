import { createStore, type StoreApi } from 'zustand/vanilla';
import type { EffectTarget, EffectsCommand, EffectsEngine, EffectsMenu, EffectsOperation, EffectsPlacement, EffectsSnapshot } from './types';

interface EffectsEdit { readonly id: number; readonly gesture: string; readonly target: EffectTarget; readonly draft: string; readonly invalid: boolean; readonly composing: boolean }
interface EffectsShader { readonly index: number; readonly query: string; readonly upgradeOpen: boolean }
export interface EffectsState {
  token: string | null; snapshot: EffectsSnapshot | null; menu: EffectsMenu | null; edit: EffectsEdit | null; shader: EffectsShader | null;
  connect(engine: EffectsEngine): void; disconnect(): void; publish(): void;
  command(token: string, command: EffectsCommand): boolean;
  begin(token: string, target: EffectTarget): number | null;
  input(token: string, id: number, value: string, composing?: boolean): boolean;
  step(token: string, id: number, direction: number, shift: boolean): boolean;
  finish(token: string, id: number, reason: 'enter' | 'blur' | 'cancel'): boolean;
  openMenu(token: string, menu: EffectsMenu): boolean; closeMenu(token: string, parent?: boolean): boolean;
  placeMenu(token: string, menu: EffectsMenu, rect: DOMRect): EffectsPlacement | null;
  hasColorEditor(token: string, index: number): boolean;
  openNative(token: string, kind: 'styles' | 'color', index: number | null, anchor: HTMLElement): boolean;
  openShader(token: string, index: number): boolean; closeShader(token: string): boolean;
  shaderQuery(token: string, value: string): boolean; shaderAction(token: string, action: 'create' | 'agents' | 'upgrade'): boolean;
  cancelInteractions(): void;
}
type Lease = { token: string; engine: EffectsEngine; abort: AbortController; released: boolean };

export function createInspectorEffectsStore(report: (error: unknown) => void = error => console.warn('Effects interaction failed', error)) {
  let engine: EffectsEngine | null = null, active: Lease | null = null, busy = false, reading = false, pending = false, sequence = 0;
  const retired = new Set<Lease>();
  const current = (lease: Lease) => active === lease && engine === lease.engine && !lease.released && !lease.abort.signal.aborted && lease.engine.isCurrent(lease.token);
  const operation = (lease: Lease): EffectsOperation => ({ sectionToken: lease.token, signal: lease.abort.signal, isCurrent: () => current(lease) });
  function cleanup() {
    if (busy || reading) return;
    for (const lease of retired) { retired.delete(lease);if (lease.released) continue;lease.released = true;
      try { lease.engine.release(lease.token); } catch (error) { report(error); } }
  }
  function drop(lease: Lease) {
    if (active === lease) { active = null;store.setState({ token: null, snapshot: null, menu: null, edit: null, shader: null }); }
    lease.abort.abort();retired.add(lease);cleanup();
  }
  function own(token: string) { const lease = active;if (!lease || lease.token !== token) return null;
    if (!current(lease)) { drop(lease);return null; }return lease; }
  function run<T>(token: string, rejected: T, action: (lease: Lease) => T): T {
    if (busy || reading) return rejected;let lease: Lease | null = null;
    try { lease = own(token);if (!lease) return rejected;busy = true;return action(lease); }
    catch (error) { report(error);if (lease) drop(lease);return rejected; }
    finally { busy = false;cleanup();store.getState().publish(); }
  }
  const editFor = (token: string, id: number): EffectsEdit | null => store.getState().token === token && store.getState().edit?.id === id ? store.getState().edit : null;
  const store: StoreApi<EffectsState> = createStore<EffectsState>((set, get) => ({
    token: null, snapshot: null, menu: null, edit: null, shader: null,
    connect(next) { if (active) drop(active);engine = next;get().publish(); },
    disconnect() { engine = null;if (active) drop(active);set({ token: null, snapshot: null, menu: null, edit: null, shader: null });cleanup(); },
    publish() {
      if (busy || reading) { pending = true;return; }reading = true;pending = false;
      const previous = active, previousMenu = get().menu, preserveMenu = !get().edit;
      try {
        if (active && !current(active)) drop(active);
        if (!active && engine) {
          const captured = engine, token = captured.capture();
          if (token) { const lease = { token, engine: captured, abort: new AbortController(), released: false };
            if (engine !== captured) { lease.abort.abort();retired.add(lease); }else active = lease; }
        }
        const lease = active;if (!lease) { set({ token: null, snapshot: null, menu: null, edit: null, shader: null });return; }
        const snapshot = lease.engine.read(lease.token);
        if (!snapshot || !current(lease)) { drop(lease);return; }
        let menu = get().menu;
        if (preserveMenu && previous && previous !== lease && previous.engine === lease.engine && previousMenu
          && lease.engine.canRetainMenu?.(previous.token, lease.token, previousMenu) === true) menu = previousMenu;
        menu = menu && (!snapshot.rows[menu.index]
          || snapshot.styleName && lease.engine.canInspectMenu?.(lease.token, menu) !== true) ? null : menu;
        const shader = get().shader;
        set({ token: lease.token, snapshot, menu, shader: shader && snapshot.editable && menu?.index === shader.index ? shader : null });
      } catch (error) { report(error);if (active) drop(active); }
      finally { reading = false;cleanup();if (pending) get().publish(); }
    },
    command(token, command) {
      if (command.kind === 'shader-preset' && (!get().shader || get().shader?.upgradeOpen || get().shader?.index !== command.index)) return false;
      const edit = get().edit;if (edit && !get().finish(token, edit.id, 'blur')) return false;
      return run(token, false, lease => {
        if (!lease.engine.execute(token, Object.freeze({ ...command }), operation(lease)) || !current(lease)) return false;
        const menu = get().menu;
        if (command.kind === 'shader-preset') set({ shader: null, menu: menu ? { ...menu, kind: 'settings' } : null });
        if (menu && command.kind === 'remove') set({ menu: command.index === menu.index ? null : { ...menu, index: menu.index > command.index ? menu.index - 1 : menu.index } });
        if (menu && command.kind === 'reorder') {
          const index = menu.index === command.index ? command.toIndex
            : command.index < menu.index && command.toIndex >= menu.index ? menu.index - 1
              : command.index > menu.index && command.toIndex <= menu.index ? menu.index + 1 : menu.index;
          set({ menu: { ...menu, index } });
        }
        return true;
      });
    },
    begin(token, target) {
      if (get().edit) return null;
      return run<number | null>(token, null, lease => {
        const field = get().snapshot?.rows[target.index]?.fields[target.field];
        if (!field || !get().snapshot?.editable) return null;
        const gesture = lease.engine.begin(token, Object.freeze({ ...target }), operation(lease));if (!gesture || !current(lease)) return null;
        const id = ++sequence;set({ edit: { id, gesture, target, draft: field.label, invalid: false, composing: false } });return id;
      });
    },
    input(token, id, value, composing = false) {
      return run(token, false, lease => {
        const edit = editFor(token, id);if (!edit) return false;
        set({ edit: { ...edit, draft: value, composing, invalid: false } });
        if (composing) return true;
        const parsed = lease.engine.parse(token, edit.target, value, operation(lease));
        return parsed === null || lease.engine.preview(token, edit.gesture, parsed, operation(lease)) && current(lease);
      });
    },
    step(token, id, direction, shift) {
      return run(token, false, lease => {
        const edit = editFor(token, id);if (!edit || edit.composing || edit.target.field === 'hex') return false;
        const port = operation(lease), parsed = lease.engine.parse(token, edit.target, edit.draft, port);if (typeof parsed !== 'number') return false;
        const value = lease.engine.step(token, edit.target, parsed, direction, shift, port);
        if (value === null || !lease.engine.preview(token, edit.gesture, value, port) || !current(lease)) return false;
        set({ edit: { ...edit, draft: String(value), invalid: false } });return true;
      });
    },
    finish(token, id, reason) {
      return run(token, false, lease => {
        const edit = editFor(token, id);if (!edit || edit.composing && reason !== 'cancel') return false;
        const port = operation(lease), parsed = lease.engine.parse(token, edit.target, edit.draft, port);
        let cancel = reason === 'cancel';
        if (!cancel && parsed === null) { if (reason === 'enter') { set({ edit: { ...edit, invalid: true } });return false; }cancel = true; }
        if (!cancel && !lease.engine.preview(token, edit.gesture, parsed!, port)) return false;
        const accepted = lease.engine.finish(token, edit.gesture, cancel ? 'cancel' : 'commit', port);
        if (get().edit?.id === id) set({ edit: null });return accepted && current(lease);
      });
    },
    openMenu(token, menu) {
      const edit = get().edit;if (edit && !get().finish(token, edit.id, 'blur')) return false;
      return run(token, false, lease => {
        if (!get().snapshot?.rows[menu.index] || get().snapshot?.styleName && lease.engine.canInspectMenu?.(token, menu) !== true
          || !lease.engine.closeTransient(token, operation(lease)) || !current(lease)) return false;
        set({ menu: Object.freeze({ ...menu }), shader: null });return true;
      });
    },
    closeMenu(token, parent = false) {
      const edit = get().edit;if (edit && !get().finish(token, edit.id, 'blur')) return false;
      return run(token, false, lease => {
        if (!parent && (!lease.engine.closeTransient(token, operation(lease)) || !current(lease))) return false;
        const menu = get().menu;set({ menu: parent && menu ? { ...menu, kind: 'settings' } : null, shader: null });return true;
      });
    },
    hasColorEditor(token, index) {
      try { const lease = own(token);return !!lease && lease.engine.hasColorEditor?.(token, index) === true && current(lease); }
      catch (error) { report(error);return false; }
    },
    placeMenu(token, menu, rect) {
      let lease: Lease | null = null;
      try { lease = own(token);return lease ? lease.engine.placeMenu(token, menu, rect, operation(lease)) : null; }
      catch (error) { report(error);if (lease) drop(lease);return null; }
    },
    openNative(token, kind, index, anchor) {
      const edit = get().edit;if (edit && !get().finish(token, edit.id, 'blur')) return false;
      return run(token, false, lease => { set({ shader: null, ...(kind !== 'color' ? { menu: null } : {}) });return lease.engine.openNative(token, kind, index, anchor, operation(lease)) && current(lease); });
    },
    openShader(token, index) {
      const edit = get().edit;if (edit && !get().finish(token, edit.id, 'blur')) return false;
      return run(token, false, lease => {
        const menu = get().menu;
        if (!get().snapshot?.editable || !get().snapshot?.rows[index] || menu?.index !== index
          || lease.engine.canInspectMenu?.(token, menu) !== true
          || !lease.engine.closeTransient(token, operation(lease)) || !current(lease)) return false;
        set({ menu: { ...menu, kind: 'type' }, shader: { index, query: '', upgradeOpen: false } });return true;
      });
    },
    closeShader(token) {
      return run(token, false, () => {
        if (!get().shader) return false;
        const menu = get().menu;set({ shader: null, menu: menu ? { ...menu, kind: 'settings' } : null });return true;
      });
    },
    shaderQuery(token, value) {
      return run(token, false, () => { const shader = get().shader;
        if (!shader || shader.upgradeOpen || !get().snapshot?.editable) return false;
        set({ shader: { ...shader, query: value } });return true;
      });
    },
    shaderAction(token, action) {
      return run(token, false, lease => { const shader = get().shader;
        if (!shader || !get().snapshot?.editable) return false;
        if (action === 'create') { if (shader.upgradeOpen) return false;set({ shader: { ...shader, upgradeOpen: true } });return true; }
        if (shader.upgradeOpen !== (action === 'upgrade')) return false;
        return lease.engine.shaderAction?.(token, action, operation(lease)) === true && current(lease);
      });
    },
    cancelInteractions() { const token = get().token, edit = get().edit;if (token && edit) get().finish(token, edit.id, 'cancel');set({ menu: null, shader: null }); },
  }));
  return store;
}
