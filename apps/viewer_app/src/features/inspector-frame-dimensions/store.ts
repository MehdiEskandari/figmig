import { createStore } from 'zustand/vanilla';
import type { FrameDimensionsEngine, FrameDimensionsMenu, FrameDimensionsSnapshot } from './types';

export interface FrameDimensionsState {
  token: string | null; snapshot: FrameDimensionsSnapshot | null; menu: FrameDimensionsMenu | null;
  selection: { identity: string; key: string } | null;
  connect(engine: FrameDimensionsEngine): void; disconnect(): void; publish(): void;
  open(anchor: HTMLElement): boolean; close(): void; choose(key: string): boolean;
}
export function createInspectorFrameDimensionsStore(report: (error: unknown) => void = console.error) {
  let engine: FrameDimensionsEngine | null = null, busy = false;
  let lease: { engine: FrameDimensionsEngine; token: string } | null = null;
  const current = (value: NonNullable<typeof lease>) => lease === value && engine === value.engine && value.engine.isCurrent(value.token);
  const store = createStore<FrameDimensionsState>((set, get) => ({
    token: null, snapshot: null, menu: null, selection: null,
    connect(next) { get().close(); engine = next; },
    disconnect() { get().close(); engine = null; set({ selection: null }); },
    publish() {
      if (busy || !lease) return;
      try {
        const value = lease, snapshot = current(value) && get().menu?.anchor.isConnected ? value.engine.read(value.token) : null;
        if (!snapshot || !current(value)) { get().close(); return; }
        set({ snapshot });
      } catch (error) { report(error); get().close(); }
    },
    open(anchor) {
      if (busy || !engine || !anchor.isConnected) return false;
      if (get().menu?.anchor === anchor) { get().close(); return true; }
      get().close(); const captured = engine, token = captured.capture(); if (!token) return false;
      lease = { engine: captured, token };
      try {
        const snapshot = current(lease) ? captured.read(token) : null;
        if (!snapshot || !current(lease)) { get().close(); return false; }
        const position = captured.position(anchor); if (!current(lease)) { get().close(); return false; }
        set({ token, snapshot, menu: { ...position, anchor } }); return true;
      } catch (error) { report(error); get().close(); return false; }
    },
    close() {
      const previous = lease; lease = null;
      set({ token: null, snapshot: null, menu: null }); if (previous) previous.engine.release(previous.token);
    },
    choose(key) {
      const value = lease, menu = get().menu, snapshot = get().snapshot;
      if (busy || !value || !menu || !snapshot || !current(value)) { if (!busy) get().close(); return false; }
      busy = true;
      try {
        const accepted = value.engine.execute(value.token, key, { anchor: menu.anchor, isCurrent: () => current(value) }) === true;
        if (accepted && lease === value && engine === value.engine) set({ selection: { identity: snapshot.identity, key } }); return accepted;
      } catch (error) { report(error); return false; }
      finally { busy = false; get().close(); }
    },
  }));
  return store;
}
