import { createStore } from 'zustand/vanilla';
import type { FramePresetCommand, FramePresetEngine, FramePresetSnapshot } from './types';

export interface FramePresetState {
  token: string | null; snapshot: FramePresetSnapshot | null;
  sessionScope: string; expanded: string; dismissed: boolean;
  connect(engine: FramePresetEngine): void; disconnect(): void; publish(): void;
  toggle(token: string, groupId: string): boolean; dismiss(token: string): boolean;
  command(token: string, command: FramePresetCommand, anchor: HTMLElement): boolean;
}
interface Lease { readonly token: string; readonly engine: FramePresetEngine }
export function createInspectorFramePresetsStore(report: (error: unknown) => void = console.error) {
  let engine: FramePresetEngine | null = null, active: Lease | null = null;
  let busy = false, reading = false, requested = false;
  function drop(lease: Lease) {
    if (active === lease) { active = null; store.setState({ token: null, snapshot: null }); }
    lease.engine.release(lease.token);
  }
  function current(lease: Lease) { return active === lease && engine === lease.engine && lease.engine.isCurrent(lease.token); }
  function own(token: string) {
    const lease = active; if (!lease || lease.token !== token) return null;
    if (!current(lease)) { drop(lease); return null; } return lease;
  }
  const store = createStore<FramePresetState>((set, get) => ({
    token: null, snapshot: null, sessionScope: '', expanded: 'phone', dismissed: false,
    connect(next) { if (active) drop(active); engine = next; set({ sessionScope: '', dismissed: false }); get().publish(); },
    disconnect() { engine = null; if (active) drop(active);
      set({ token: null, snapshot: null, sessionScope: '', expanded: 'phone', dismissed: false }); },
    publish() {
      if (busy || reading) { requested = true; return; } reading = true; requested = false;
      try {
        if (active && !current(active)) drop(active);
        if (!active && engine) {
          const captured = engine, token = captured.capture();
          if (token) {
            if (engine !== captured) captured.release(token);
            else { active = { token, engine: captured }; if (!current(active)) drop(active); }
          }
        }
        const lease = active; if (!lease) { set({ token: null, snapshot: null }); return; }
        const snapshot = lease.engine.read(lease.token);
        if (!snapshot || !current(lease)) { drop(lease); return; }
        const sameSession = get().sessionScope === snapshot.scopeKey;
        set({ token: lease.token, snapshot, sessionScope: snapshot.scopeKey,
          expanded: sameSession ? get().expanded : snapshot.defaultGroup,
          dismissed: sameSession && get().dismissed });
      } catch (error) { report(error); if (active) drop(active); }
      finally { reading = false; if (requested) get().publish(); }
    },
    toggle(token, groupId) {
      if (busy || reading || !own(token) || !get().snapshot?.groups.some(group => group.id === groupId)) return false;
      set({ expanded: get().expanded === groupId ? '' : groupId }); return true;
    },
    dismiss(token) { if (busy || reading || !own(token)) return false; set({ dismissed: true }); return true; },
    command(token, command, anchor) {
      if (busy || reading) return false;
      const lease = own(token); if (!lease) return false; busy = true;
      try { return lease.engine.execute(token, Object.freeze({ ...command }),
        Object.freeze({ anchor, isCurrent: () => current(lease) })); }
      catch (error) { report(error); if (active === lease) drop(lease); return false; }
      finally { busy = false; get().publish(); }
    },
  }));
  return store;
}
