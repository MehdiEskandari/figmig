import { createStore } from 'zustand/vanilla';
import type { PencilCommand, PencilCompletion, PencilEngine, PencilFieldTarget, PencilFinish, PencilOperation, PencilPickerRequest, PencilSnapshot, PencilUi } from './types';

export interface PencilEdit { readonly id: number; readonly target: PencilFieldTarget; readonly draft: string; readonly valid: boolean; readonly composing: boolean }
export interface PencilState {
  token: string | null;
  snapshot: PencilSnapshot | null;
  edit: PencilEdit | null;
  ui: PencilUi;
  tipHidden: boolean;
  popoverPosition: Readonly<{ left: number; top: number }> | null;
  connect(engine: PencilEngine): void;
  disconnect(): void;
  publish(): void;
  begin(token: string, target: PencilFieldTarget): number | null;
  input(token: string, id: number, value: string, composing?: boolean): boolean;
  finish(token: string, id: number, reason: PencilFinish): PencilCompletion | null;
  command(token: string, command: PencilCommand): boolean;
  openPicker(token: string, request: PencilPickerRequest, anchor?: HTMLElement): boolean;
  changeUi(token: string, patch: Partial<PencilUi>): boolean;
  dismissTip(token: string): void;
  movePopover(token: string, position: Readonly<{ left: number; top: number }>): boolean;
  cancelInteractions(): void;
}
type Lease = { token: string; engine: PencilEngine; abort: AbortController; session: { id: number; token: string } | null; released: boolean };
const initialUi = (): PencilUi => ({ settingsOpen: false, menu: null });

/** Scalar UI only. Accepted native tool previews survive Escape/retirement;
 * there is no document-history mirror or raw paint/configuration in this store.
 * Tip dismissal is an app-session UI preference and survives tool/page changes. */
export function createInspectorPencilStore(report: (error: unknown) => void = error => console.warn('Pencil interaction failed', error)) {
  let engine: PencilEngine | null = null, active: Lease | null = null, sequence = 0, busy = false, reading = false;
  const retired = new Set<Lease>();
  function current(lease: Lease) {
    if (active !== lease || lease.released || lease.abort.signal.aborted || engine !== lease.engine) return false;
    try { return lease.engine.isCurrent(lease.token) && active === lease && !lease.abort.signal.aborted && engine === lease.engine; }
    catch (error) { report(error);return false; }
  }
  const operation = (lease: Lease): PencilOperation => ({ sectionToken: lease.token, signal: lease.abort.signal, isCurrent: () => current(lease) });
  function cleanup() {
    if (busy) return;
    for (const lease of retired) {
      retired.delete(lease);if (lease.released) continue;lease.released = true;
      if (lease.session) try { lease.engine.finish(lease.token, lease.session.token, 'cancel', operation(lease)); } catch (error) { report(error); }
      lease.session = null;
      try { lease.engine.release(lease.token); } catch (error) { report(error); }
    }
  }
  function drop(lease: Lease) {
    if (active === lease) { active = null;store.setState({ token: null, snapshot: null, edit: null, ui: initialUi() }); }
    lease.abort.abort();retired.add(lease);cleanup();
  }
  function own(token: string) {
    const lease = active;
    if (!lease || lease.token !== token) return null;
    if (!current(lease)) { drop(lease);return null; }
    return lease;
  }
  function finish(lease: Lease, id: number, reason: PencilFinish) {
    if (busy || lease.session?.id !== id) return null;
    const session = lease.session;lease.session = null;store.setState({ edit: null });busy = true;
    try {
      const result = lease.engine.finish(lease.token, session.token, reason, operation(lease));
      if (!current(lease)) { drop(lease);return null; }
      return result;
    } catch (error) { report(error);lease.session = session;drop(lease);return null; }
    finally { busy = false;cleanup(); }
  }
  const settle = (lease: Lease) => !lease.session || finish(lease, lease.session.id, 'blur')?.accepted === true && current(lease);
  function run(token: string, action: (lease: Lease) => boolean) {
    if (busy || reading) return false;
    const lease = own(token);if (!lease || !settle(lease)) return false;
    busy = true;
    try { const accepted = action(lease);if (!current(lease)) { drop(lease);return false; }return accepted; }
    catch (error) { report(error);drop(lease);return false; }
    finally { busy = false;cleanup();store.getState().publish(); }
  }
  const store = createStore<PencilState>((set, get) => ({
    token: null, snapshot: null, edit: null, ui: initialUi(), tipHidden: false, popoverPosition: null,
    connect(next) { if (engine !== next) { get().disconnect();engine = next; }get().publish(); },
    disconnect() { const lease = active;engine = null;if (lease) drop(lease); },
    publish() {
      if (busy || reading || !engine) return;
      reading = true;
      try {
        if (active && !current(active)) drop(active);
        if (!active) {
          const owner = engine, token = owner.capture();if (!token) return;
          if (engine !== owner) { owner.release(token);return; }
          active = { token, engine: owner, abort: new AbortController(), session: null, released: false };
        }
        const lease = active;
        if (!current(lease)) { drop(lease);return; }
        const snapshot = lease.engine.read(lease.token, get().ui);
        if (!current(lease) || !snapshot?.visible) { drop(lease);return; }
        set({ token: lease.token, snapshot });
      } catch (error) { report(error);if (active) drop(active); }
      finally { reading = false;cleanup(); }
    },
    begin(token, target) {
      if (busy || reading) return null;
      const lease = own(token);if (!lease || !settle(lease)) return null;
      busy = true;
      try {
        const result = lease.engine.begin(token, target, operation(lease));if (!result) return null;
        const session = { id: ++sequence, token: result.sessionToken };lease.session = session;
        if (!current(lease)) { drop(lease);return null; }
        set({ edit: { id: session.id, target, draft: result.value, valid: true, composing: false } });return session.id;
      } catch (error) { report(error);drop(lease);return null; }
      finally { busy = false;cleanup();get().publish(); }
    },
    input(token, id, value, composing = false) {
      if (busy || reading) return false;
      const lease = own(token), edit = get().edit;
      if (!lease || lease.session?.id !== id || edit?.id !== id) return false;
      set({ edit: { ...edit, draft: value, composing } });if (composing) return true;
      busy = true;
      try {
        const result = lease.engine.preview(token, lease.session.token, edit.target, value, operation(lease));
        if (!current(lease)) { drop(lease);return false; }
        if (get().edit?.id === id) set({ edit: { ...edit, draft: result.draft ?? value, valid: result.valid, composing: false } });
        return result.accepted;
      } catch (error) { report(error);drop(lease);return false; }
      finally { busy = false;cleanup();get().publish(); }
    },
    finish(token, id, reason) { const lease = own(token);if (!lease) return null;const result = finish(lease, id, reason);get().publish();return result; },
    command(token, command) { return run(token, lease => lease.engine.execute(token, command, operation(lease))); },
    openPicker(token, request, anchor) {
      return run(token, lease => { set({ ui: initialUi() });return lease.engine.openPicker(token,
        Object.freeze({ ...request }), Object.freeze({ ...operation(lease), ...(anchor ? { anchor } : {}) })); });
    },
    changeUi(token, patch) {
      return run(token, lease => {
        if (patch.settingsOpen && !lease.engine.closePicker(token, operation(lease))) return false;
        set({ ui: { ...get().ui, ...patch } });return true;
      });
    },
    dismissTip(token) { if (own(token)) set({ tipHidden: true }); },
    movePopover(token, position) {
      if (!own(token) || !Number.isFinite(position.left) || !Number.isFinite(position.top)) return false;
      set({ popoverPosition: { left: position.left, top: position.top } });return true;
    },
    cancelInteractions() {
      const lease = active;if (lease && current(lease) && lease.session && !busy) finish(lease, lease.session.id, 'cancel');
      set({ ui: initialUi() });
    },
  }));
  return store;
}
