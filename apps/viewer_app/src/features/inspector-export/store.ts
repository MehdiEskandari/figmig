import { createStore } from 'zustand/vanilla';
import type { ExportCommand, ExportEngine, ExportMenu, ExportOperation, ExportPlacement, ExportSnapshot, ExportTarget } from './types';

export interface ExportEdit { readonly id: number; readonly gesture: string; readonly target: ExportTarget;
  readonly draft: string; readonly composing: boolean; readonly invalid: boolean; readonly base: number }
export interface ExportState {
  token: string | null; snapshot: ExportSnapshot | null; menu: ExportMenu | null; edit: ExportEdit | null;
  previewOpen: boolean; running: boolean;
  connect(engine: ExportEngine): void; disconnect(): void; publish(): void;
  command(token: string, command: ExportCommand): boolean;
  begin(token: string, target: ExportTarget): number | null;
  input(token: string, id: number, draft: string, composing?: boolean): boolean;
  step(token: string, id: number, direction: number, shift: boolean): boolean;
  scrub(token: string, id: number, delta: number, modifiers: Readonly<{ shift: boolean; alt: boolean }>): boolean;
  finish(token: string, id: number, reason: 'enter' | 'blur' | 'escape' | 'cancel' | 'pointer'): boolean;
  openMenu(token: string, menu: ExportMenu): boolean; closeMenu(token: string, parent?: boolean): boolean;
  togglePreview(token: string): boolean; run(token: string): Promise<boolean>;
  placeMenu(token: string, menu: ExportMenu, rect: DOMRect): ExportPlacement | null;
  mountPreview(token: string, element: HTMLElement): (() => void) | null;
  cancelInteractions(): void;
}
type Lease = { token: string; engine: ExportEngine; abort: AbortController; released: boolean };

/** Only scalar presentation, drafts and menu intent enter Zustand. Native
 * records, render payloads, history receipts and DOM anchors stay behind ports. */
export function createInspectorExportStore(report: (error: unknown) => void = error => console.warn('Export interaction failed', error)) {
  let engine: ExportEngine | null = null, active: Lease | null = null, busy = false, reading = false, needsPublish = false, sequence = 0;
  let pagePreview = false, layerPreview = false;
  const retired = new Set<Lease>();
  function current(lease: Lease): boolean {
    if (active !== lease || engine !== lease.engine || lease.abort.signal.aborted || lease.released) return false;
    try { return lease.engine.isCurrent(lease.token) && active === lease && engine === lease.engine && !lease.abort.signal.aborted; }
    catch (error) { report(error);return false; }
  }
  const operation = (lease: Lease): ExportOperation => ({ sectionToken: lease.token, signal: lease.abort.signal, isCurrent: () => current(lease) });
  function cleanup() {
    if (busy || reading) return;
    for (const lease of retired) {
      retired.delete(lease);if (lease.released) continue;lease.released = true;
      try { lease.engine.release(lease.token); } catch (error) { report(error); }
    }
  }
  function drop(lease: Lease) {
    if (active === lease) { active = null;store.setState({ token: null, snapshot: null, menu: null, edit: null, running: false }); }
    lease.abort.abort();retired.add(lease);cleanup();
  }
  function own(token: string) {
    const lease = active;if (!lease || lease.token !== token) return null;
    if (!current(lease)) { drop(lease);return null; }return lease;
  }
  function run<T>(token: string, rejected: T, action: (lease: Lease) => T): T {
    if (busy || reading) return rejected;
    const lease = own(token);if (!lease) return rejected;busy = true;
    try { return action(lease); }
    catch (error) { report(error);drop(lease);return rejected; }
    finally { busy = false;cleanup();store.getState().publish(); }
  }
  function editFor(token: string, id: number) {
    const edit = store.getState().edit;return store.getState().token === token && edit?.id === id ? edit : null;
  }
  const store = createStore<ExportState>((set, get) => ({
    token: null, snapshot: null, menu: null, edit: null, previewOpen: false, running: false,
    connect(next) { if (active) drop(active);engine = next;get().publish(); },
    disconnect() { engine = null;if (active) drop(active);pagePreview = false;layerPreview = false;
      set({ token: null, snapshot: null, menu: null, edit: null, previewOpen: false, running: false });cleanup(); },
    publish() {
      if (busy || reading) { needsPublish = true;return; }reading = true;needsPublish = false;
      try {
        if (active && !current(active)) drop(active);
        if (!active && engine) {
          const captured = engine, token = captured.capture();
          if (token) {
            const lease = { token, engine: captured, abort: new AbortController(), released: false };
            if (engine !== captured) { lease.abort.abort();retired.add(lease); }
            else { active = lease;if (!current(lease)) drop(lease); }
          }
        }
        const lease = active;if (!lease) { set({ token: null, snapshot: null, menu: null, edit: null, running: false });return; }
        let snapshot = lease.engine.read(lease.token, { previewOpen: get().previewOpen });
        if (!snapshot || !current(lease)) { drop(lease);return; }
        const previewOpen = snapshot.page ? pagePreview : layerPreview;
        if (previewOpen !== get().previewOpen) snapshot = lease.engine.read(lease.token, { previewOpen });
        if (!snapshot || !current(lease)) { drop(lease);return; }
        set({ token: lease.token, snapshot, previewOpen });
      } catch (error) { report(error);if (active) drop(active); }
      finally { reading = false;cleanup();if (needsPublish) get().publish(); }
    },
    command(token, command) {
      const edit = get().edit;if (edit && !get().finish(token, edit.id, 'blur')) return false;
      return run(token, false, lease => {
        const accepted = lease.engine.execute(token, Object.freeze({ ...command }), operation(lease));
        if (accepted && current(lease) && !['field', 'checkbox', 'color-profile', 'resampling'].includes(command.kind)) set({ menu: null });
        return accepted && current(lease);
      });
    },
    begin(token, target) {
      if (get().edit) return null;
      return run<number | null>(token, null, lease => {
        const setting = get().snapshot?.settings[target.index];if (!setting || !get().snapshot?.editable) return null;
        const gesture = lease.engine.begin(token, Object.freeze({ ...target }), operation(lease));if (!gesture || !current(lease)) return null;
        const id = ++sequence;
        set({ edit: { id, gesture, target: Object.freeze({ ...target }), draft: target.field === 'suffix' ? setting.suffix : setting.numberLabel,
          composing: false, invalid: false, base: setting.constraintValue } });return id;
      });
    },
    input(token, id, draft, composing = false) {
      if (!own(token)) return false;const edit = editFor(token, id);if (!edit) return false;
      set({ edit: { ...edit, draft, composing, invalid: false } });return true;
    },
    step(token, id, direction, shift) {
      return run(token, false, lease => {
        const edit = editFor(token, id);if (!edit || edit.composing || edit.target.field !== 'constraintValue') return false;
        const port = operation(lease), parsed = lease.engine.parse(token, edit.draft, port);if (parsed === null) return false;
        const value = lease.engine.step(token, edit.target, parsed, direction, shift, port);
        if (value === null || !lease.engine.preview(token, edit.gesture, value, port) || !current(lease)) return false;
        set({ edit: { ...edit, draft: String(value), invalid: false } });return true;
      });
    },
    scrub(token, id, delta, modifiers) {
      return run(token, false, lease => {
        const edit = editFor(token, id);if (!edit || edit.target.field !== 'constraintValue') return false;
        const port = operation(lease), value = lease.engine.scrub(token, edit.target, edit.base, delta, modifiers, port);
        if (value === null || !lease.engine.preview(token, edit.gesture, value, port) || !current(lease)) return false;
        set({ edit: { ...edit, draft: String(value), invalid: false } });return true;
      });
    },
    finish(token, id, reason) {
      return run(token, false, lease => {
        const edit = editFor(token, id);if (!edit || edit.composing && !['cancel', 'escape'].includes(reason)) return false;
        const port = operation(lease);let cancel = ['escape', 'cancel'].includes(reason);
        const value = edit.target.field === 'suffix' ? edit.draft : lease.engine.parse(token, edit.draft, port);
        if (!cancel && value === null) {
          if (reason === 'enter') { set({ edit: { ...edit, invalid: true } });return false; }
          cancel = true;
        }
        if (!cancel && !lease.engine.preview(token, edit.gesture, value!, port)) return false;
        const accepted = lease.engine.finish(token, edit.gesture, cancel ? 'cancel' : 'commit', port);
        if (get().edit?.id === id) set({ edit: null });return accepted && current(lease);
      });
    },
    openMenu(token, menu) {
      const edit = get().edit;if (edit && !get().finish(token, edit.id, 'blur')) return false;
      return run(token, false, lease => {
        if (!get().snapshot?.settings[menu.index]) return false;
        if (!lease.engine.closeTransient(token, operation(lease)) || !current(lease)) return false;
        set({ menu: Object.freeze({ ...menu }) });return true;
      });
    },
    closeMenu(token, parent = false) {
      if (!own(token)) return false;
      const edit = get().edit;if (edit && !get().finish(token, edit.id, 'blur')) return false;
      const menu = get().menu;set({ menu: parent && menu && ['color-profile', 'resampling'].includes(menu.kind)
        ? { kind: 'advanced', index: menu.index } : null });return true;
    },
    togglePreview(token) {
      return run(token, false, () => {
        const snapshot = get().snapshot;if (!snapshot || snapshot.count > 1) return false;
        const previewOpen = !get().previewOpen;if (snapshot.page) pagePreview = previewOpen;else layerPreview = previewOpen;
        set({ previewOpen });return true;
      });
    },
    async run(token) {
      const edit = get().edit;if (edit && !get().finish(token, edit.id, 'blur')) return false;
      const lease = own(token);if (!lease || get().running || busy || reading) return false;
      set({ running: true, menu: null });
      try { return await lease.engine.run(token, operation(lease)) && current(lease); }
      catch (error) { if (current(lease)) report(error);return false; }
      finally { if (active === lease) { set({ running: false });get().publish(); } }
    },
    placeMenu(token, menu, rect) { const lease = own(token);return lease ? lease.engine.placeMenu(token, menu, rect, operation(lease)) : null; },
    mountPreview(token, element) { const lease = own(token);return lease ? lease.engine.mountPreview(token, element, operation(lease)) : null; },
    cancelInteractions() {
      const token = get().token, edit = get().edit;if (token && edit) get().finish(token, edit.id, 'cancel');set({ menu: null });
    },
  }));
  return store;
}
