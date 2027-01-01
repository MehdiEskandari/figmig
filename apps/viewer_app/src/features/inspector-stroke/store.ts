import { createStore } from 'zustand/vanilla';
import type { StrokeChoice, StrokeCommand, StrokeCompletion, StrokeEngine, StrokeField, StrokeFieldId, StrokeFinishReason, StrokeOperation, StrokeSnapshot, StrokeUi } from './types';

export interface StrokeEdit {
  readonly id: number;
  readonly field: StrokeFieldId;
  readonly kind: 'field' | 'scrub';
  readonly draft: string;
  readonly valid: boolean;
  readonly composing: boolean;
}
export interface StrokeState {
  sectionToken: string | null;
  snapshot: StrokeSnapshot | null;
  ui: StrokeUi;
  edit: StrokeEdit | null;
  connect(engine: StrokeEngine): void;
  disconnect(): void;
  publish(): void;
  begin(token: string, field: StrokeFieldId, kind?: 'field' | 'scrub'): number | null;
  input(token: string, edit: number, value: string | number, composing?: boolean): boolean;
  composition(token: string, edit: number, composing: boolean): boolean;
  step(token: string, edit: number, direction: -1 | 1, modifiers: { shift: boolean; alt: boolean }): boolean;
  finish(token: string, edit: number, reason: StrokeFinishReason): StrokeCompletion | null;
  command(token: string, command: StrokeCommand): boolean;
  changeUi(token: string, patch: Partial<StrokeUi>): boolean;
}
type Session = { id: number; token: string; field: StrokeFieldId; kind: 'field' | 'scrub' };
type Lease = { engine: StrokeEngine; token: string; abort: AbortController; session: Session | null; released: boolean };
const initialUi = (): StrokeUi => ({ open: null, settingsOpen: false, menu: null });
export const strokeFields = (snapshot: StrokeSnapshot | null): readonly StrokeField[] => [...(snapshot?.fields || []), ...(snapshot?.settings?.fields || [])];
export const strokeChoices = (snapshot: StrokeSnapshot | null): readonly StrokeChoice[] => [
  ...(snapshot?.choices || []), ...(snapshot?.individual ? [snapshot.individual] : []),
  ...(snapshot?.endpoints?.controls || []), ...(snapshot?.settings?.choices || []), ...(snapshot?.settings?.endpoints || []),
];
const canContinue = (result: StrokeCompletion | null) => result?.status === 'unchanged'
  || result?.accepted === true && ['committed', 'cancelled'].includes(result.status);

/** One scoped UI owner. Native records, sessions and cancellation guards stay in
 * closures. A stale input cannot follow a new capture even if its field is equal. */
export function createInspectorStrokeStore(options: { report?: (error: unknown) => void } = {}) {
  let engine: StrokeEngine | null = null, active: Lease | null = null;
  let busy = false, reading = false, sequence = 0;
  const retired = new Set<Lease>();
  const report = (error: unknown) => { options.report?.(error); };
  const current = (lease: Lease) => {
    if (active !== lease || lease.abort.signal.aborted || lease.released || engine !== lease.engine) return false;
    try {
      const accepted = lease.engine.isCurrent(lease.token) === true;
      return accepted && active === lease && !lease.abort.signal.aborted && !lease.released && engine === lease.engine;
    } catch (error) { report(error);return false; }
  };
  const operation = (lease: Lease): StrokeOperation => ({ sectionToken: lease.token, signal: lease.abort.signal, isCurrent: () => current(lease) });
  const cleanup = (lease: Lease) => {
    if (lease.released) return;
    lease.released = true;
    const session = lease.session;lease.session = null;
    if (session) try { lease.engine.finish(lease.token, session.token, 'cancel', operation(lease)); } catch (error) { report(error); }
    try { lease.engine.release(lease.token); } catch (error) { report(error); }
  };
  const flushRetired = () => { if (!busy) for (const lease of retired) { retired.delete(lease);cleanup(lease); } };
  const drop = (lease: Lease) => {
    if (active === lease) { active = null;store.setState({ sectionToken: null, snapshot: null, edit: null, ui: initialUi() }); }
    lease.abort.abort();retired.add(lease);flushRetired();
  };
  const own = (token: string) => {
    const lease = active;
    if (!lease || lease.token !== token) return null;
    if (!current(lease)) { drop(lease);return null; }
    return lease;
  };
  const finish = (lease: Lease, id: number, reason: StrokeFinishReason): StrokeCompletion | null => {
    const session = lease.session;
    if (!session || session.id !== id || busy) return null;
    lease.session = null;store.setState({ edit: null });busy = true;
    try {
      const result = lease.engine.finish(lease.token, session.token, reason, operation(lease));
      if (!current(lease)) { drop(lease);return null; }
      return result;
    } catch (error) { report(error);lease.session = session;drop(lease);return null; }
    finally { busy = false;flushRetired(); }
  };
  const settle = (lease: Lease) => !lease.session || canContinue(finish(lease, lease.session.id, 'blur')) && current(lease);
  const store = createStore<StrokeState>((set, get) => ({
    sectionToken: null, snapshot: null, edit: null, ui: initialUi(),
    connect(next) {
      if (engine === next) { get().publish();return; }
      get().disconnect();engine = next;get().publish();
    },
    disconnect() {
      const lease = active;
      if (lease && !busy && current(lease) && lease.session) finish(lease, lease.session.id, 'cancel');
      engine = null;if (lease) drop(lease);
    },
    publish() {
      if (busy || reading || !engine) return;
      reading = true;
      try {
        if (active && !current(active)) drop(active);
        if (!active) {
          const owner = engine, token = owner.capture();
          if (!token) return;
          if (engine !== owner) { owner.release(token);return; }
          active = { engine: owner, token, abort: new AbortController(), session: null, released: false };
        }
        const lease = active;
        if (!current(lease)) { drop(lease);return; }
        const snapshot = lease.engine.read(lease.token, get().ui);
        if (!current(lease) || !snapshot?.visible) { drop(lease);return; }
        set({ sectionToken: lease.token, snapshot });
      } catch (error) { report(error);if (active) drop(active); }
      finally { reading = false;flushRetired(); }
    },
    begin(token, field, kind = 'field') {
      if (busy || reading) return null;
      const lease = own(token);if (!lease || !settle(lease)) return null;
      get().publish();if (!current(lease)) return null;
      const descriptor = strokeFields(get().snapshot).find(item => item.id === field);
      if (!descriptor?.enabled || kind === 'scrub' && !descriptor.scrubbable) return null;
      busy = true;
      try {
        const result = lease.engine.begin(token, field, kind, operation(lease));
        if (!result) return null;
        const session = { id: ++sequence, token: result.sessionToken, field, kind };
        lease.session = session;
        if (!current(lease)) { drop(lease);return null; }
        set({ edit: { id: session.id, field, kind, draft: String(result.value), valid: true, composing: false } });
        return session.id;
      } catch (error) { report(error);drop(lease);return null; }
      finally { busy = false;flushRetired();get().publish(); }
    },
    input(token, id, value, composing = false) {
      if (busy || reading) return false;
      const lease = own(token), edit = get().edit;
      if (!lease || lease.session?.id !== id || edit?.id !== id) return false;
      set({ edit: { ...edit, draft: String(value), composing } });
      if (composing) return true;
      busy = true;
      try {
        const result = lease.engine.preview(token, lease.session.token, value, operation(lease));
        if (!current(lease)) { drop(lease);return false; }
        if (get().edit?.id === id) set({ edit: { ...edit, draft: result.draft ?? String(value), valid: result.valid, composing: false } });
        return result.accepted === true;
      } catch (error) { report(error);drop(lease);return false; }
      finally { busy = false;flushRetired();get().publish(); }
    },
    composition(token, id, composing) {
      if (busy) return false;
      const lease = own(token), edit = get().edit;
      if (!lease || lease.session?.id !== id || edit?.id !== id) return false;
      set({ edit: { ...edit, composing } });return true;
    },
    step(token, id, direction, modifiers) {
      if (busy || reading || get().edit?.composing) return false;
      const lease = own(token), edit = get().edit;
      if (!lease || lease.session?.id !== id || edit?.id !== id) return false;
      busy = true;
      try {
        const result = lease.engine.step(token, lease.session.token, direction, modifiers, operation(lease));
        if (!current(lease)) { drop(lease);return false; }
        set({ edit: { ...edit, draft: result.draft ?? edit.draft, valid: result.valid } });return result.accepted === true;
      } catch (error) { report(error);drop(lease);return false; }
      finally { busy = false;flushRetired();get().publish(); }
    },
    finish(token, id, reason) {
      const lease = own(token);if (!lease) return null;
      const result = finish(lease, id, reason);get().publish();return result;
    },
    command(token, command) {
      if (busy || reading) return false;
      const lease = own(token);if (!lease || !settle(lease)) return false;
      get().publish();if (!current(lease)) return false;
      const snapshot = get().snapshot;
      const allowed = command.kind === 'choice'
        ? strokeChoices(snapshot).some(choice => choice.id === command.id && choice.enabled && choice.options.some(option => option.value === command.value))
        : command.kind === 'swap-endpoints' ? snapshot?.endpoints?.swap && snapshot.endpoints.enabled
          : snapshot?.settings?.flipProfile.visible && snapshot.settings.flipProfile.enabled;
      if (!allowed) return false;
      busy = true;
      try {
        const accepted = lease.engine.execute(token, command, operation(lease));
        if (!current(lease)) { drop(lease);return false; }
        if (accepted === true) set({ ui: { ...get().ui, menu: null } });
        return accepted === true;
      } catch (error) { report(error);drop(lease);return false; }
      finally { busy = false;flushRetired();get().publish(); }
    },
    changeUi(token, patch) {
      if (busy || reading) return false;
      const lease = own(token);if (!lease || !settle(lease)) return false;
      get().publish();if (!current(lease)) return false;
      const snapshot = get().snapshot;
      if (patch.open === false && snapshot?.disclosure?.fixedOpen) return false;
      if (patch.settingsOpen === true && !snapshot?.settings?.enabled) return false;
      if (patch.menu && !strokeChoices(snapshot).some(choice => choice.id === patch.menu && choice.enabled)) return false;
      set({ ui: { ...get().ui, ...patch } });get().publish();return current(lease);
    },
  }));
  return store;
}
