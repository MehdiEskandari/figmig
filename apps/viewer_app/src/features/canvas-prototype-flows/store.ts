import { createStore } from 'zustand/vanilla';
import type {
  CanvasPrototypeFlowFocus, CanvasPrototypeFlowOperation, CanvasPrototypeFlowPointer,
  CanvasPrototypeFlowRename, CanvasPrototypeFlowsEngine, CanvasPrototypeFlowsSnapshot,
} from './types';

export interface CanvasPrototypeFlowsState {
  snapshot: CanvasPrototypeFlowsSnapshot | null;
  rename: CanvasPrototypeFlowRename | null;
  focus: CanvasPrototypeFlowFocus | null;
  connect(engine: CanvasPrototypeFlowsEngine): void;
  disconnect(): void;
  publish(): void;
  cancel(): void;
  begin(nodeId: string): boolean;
  draft(receipt: string, value: string): boolean;
  composition(receipt: string, active: boolean, value: string): boolean;
  finish(receipt: string, reason: 'blur' | 'enter' | 'escape', value: string): boolean;
  /** Settle only this exact existing opening; composition blocks the gesture. */
  beforeDrag(): boolean;
  pan(pointer: CanvasPrototypeFlowPointer): boolean;
  beginDrag(nodeId: string, pointer: CanvasPrototypeFlowPointer): boolean;
  select(nodeId: string): boolean;
  preview(nodeId: string): boolean;
  isFocusCurrent(sequence: number): boolean;
  canApplyFocus(sequence: number): boolean;
  consumeFocus(sequence: number): void;
}
interface Lease {
  readonly engine: CanvasPrototypeFlowsEngine;
  readonly epoch: number;
  readonly token: string;
  readonly receipt: string;
  readonly nodeId: string;
  readonly controller: AbortController;
  consumed: boolean;
  released: boolean;
  composing: boolean;
  queuedBlur: boolean;
}
interface FocusLease {
  readonly sequence: number;
  readonly lease: Lease;
  readonly origin: Element | null;
  readonly finished: boolean;
}
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
function pointerScalars(value: CanvasPrototypeFlowPointer): CanvasPrototypeFlowPointer | null {
  if (!value || !Number.isSafeInteger(value.button) || !Number.isSafeInteger(value.pointerId)
    || !finite(value.clientX) || !finite(value.clientY)
    || value.buttons !== undefined && (!Number.isSafeInteger(value.buttons) || value.buttons < 0)
    || ['altKey', 'ctrlKey', 'metaKey', 'shiftKey'].some(key => value[key as keyof typeof value] !== undefined
      && typeof value[key as keyof typeof value] !== 'boolean')) return null;
  return Object.freeze({ button: value.button, pointerId: value.pointerId, clientX: value.clientX, clientY: value.clientY,
    ...(value.buttons === undefined ? {} : { buttons: value.buttons }),
    ...(value.altKey === undefined ? {} : { altKey: value.altKey }),
    ...(value.ctrlKey === undefined ? {} : { ctrlKey: value.ctrlKey }),
    ...(value.metaKey === undefined ? {} : { metaKey: value.metaKey }),
    ...(value.shiftKey === undefined ? {} : { shiftKey: value.shiftKey }) });
}

/** Copy declared scalar fields only. A native record, callback or accidental
 * extra field cannot enter Zustand through a publication. */
function presentation(value: CanvasPrototypeFlowsSnapshot): CanvasPrototypeFlowsSnapshot {
  if (!value || typeof value.visible !== 'boolean' || typeof value.pageId !== 'string'
    || !Array.isArray(value.badges) || value.visible && !value.pageId) throw new TypeError('Invalid canvas Flow publication');
  const ids = new Set<string>();
  const badges = value.badges.map(badge => {
    if (!badge || typeof badge.nodeId !== 'string' || !badge.nodeId || ids.has(badge.nodeId)
      || typeof badge.name !== 'string' || typeof badge.renameName !== 'string' || typeof badge.editable !== 'boolean'
      || !finite(badge.left) || !finite(badge.top) || !finite(badge.inverseScale) || badge.inverseScale <= 0
      || !badge.worldBounds || !['x', 'y', 'width', 'height'].every(key => finite(badge.worldBounds[key as keyof typeof badge.worldBounds]))
      || badge.drag !== null && (!badge.drag || typeof badge.drag.active !== 'boolean' || !finite(badge.drag.dx) || !finite(badge.drag.dy))) {
      throw new TypeError('Invalid canvas Flow badge');
    }
    ids.add(badge.nodeId);
    return Object.freeze({ nodeId: badge.nodeId, name: badge.name, renameName: badge.renameName, editable: badge.editable,
      left: badge.left, top: badge.top, inverseScale: badge.inverseScale,
      worldBounds: Object.freeze({ x: badge.worldBounds.x, y: badge.worldBounds.y, width: badge.worldBounds.width, height: badge.worldBounds.height }),
      drag: badge.drag ? Object.freeze({ active: badge.drag.active, dx: badge.drag.dx, dy: badge.drag.dy }) : null });
  });
  return Object.freeze({ visible: value.visible, pageId: value.pageId, badges: Object.freeze(badges) });
}

/** Draft, IME, terminal and focus leases are private. Geometry publications
 * never open a lease, replace a draft, or reacquire a finished field. */
export function createCanvasPrototypeFlowsStore({
  report = (error: unknown) => console.warn('Canvas Flow interaction failed', error),
  focusEnvironment = () => ({ active: typeof document === 'undefined' ? null : document.activeElement,
    body: typeof document === 'undefined' ? null : document.body }),
}: { report?: (error: unknown) => void; focusEnvironment?: () => { active: Element | null; body: Element | null } } = {}) {
  let engine: CanvasPrototypeFlowsEngine | null = null, active: Lease | null = null, executing: Lease | null = null;
  let focusLease: FocusLease | null = null, epoch = 0, receiptSequence = 0, focusSequence = 0;
  let busy = false, reading = false, cleaning = false, requested = false, queued = false;
  const retired = new Set<Lease>();
  const reportError = (error: unknown) => { try { report(error); } catch { /* Cleanup must survive reporting. */ } };
  const same = (lease: Lease) => engine === lease.engine && epoch === lease.epoch
    && !lease.released && !lease.controller.signal.aborted
    && (active === lease || executing === lease || focusLease?.lease === lease);
  function current(lease: Lease) {
    if (!same(lease)) return false;
    try { return lease.engine.isCurrent(lease.token) === true && same(lease); }
    catch (error) { reportError(error);return false; }
  }
  function queuePublish() {
    if (!requested || queued) return;
    queued = true;
    queueMicrotask(() => { queued = false;if (requested && !busy && !reading && !cleaning) store.getState().publish(); });
  }
  function cleanup() {
    if (busy || reading || cleaning) return;
    cleaning = true;
    try {
      for (const lease of retired) {
        retired.delete(lease);if (lease.released) continue;
        lease.released = true;
        try { lease.engine.release(lease.token); } catch (error) { reportError(error); }
      }
    } finally { cleaning = false;queuePublish(); }
  }
  function retire(lease: Lease) {
    lease.controller.abort();retired.add(lease);
  }
  function clearFocus() {
    const held = focusLease;focusLease = null;
    if (store.getState().focus) store.setState({ focus: null });
    if (held?.finished) retire(held.lease);
  }
  function drop(lease: Lease) {
    if (active === lease) { active = null;if (store.getState().rename) store.setState({ rename: null }); }
    if (focusLease?.lease === lease) clearFocus();
    lease.composing = false;lease.queuedBlur = false;retire(lease);cleanup();
  }
  function reset() {
    epoch++;
    const held = active;active = null;
    clearFocus();
    if (held) retire(held);
    if (executing) retire(executing);
    const state = store.getState();
    if (state.rename || state.focus) store.setState({ rename: null, focus: null });
    cleanup();
  }
  function own(receipt: string) {
    const lease = active;
    if (!lease || lease.consumed || lease.receipt !== receipt || store.getState().rename?.receipt !== receipt) return null;
    if (!current(lease)) { drop(lease);return null; }
    return lease;
  }
  function requestFocus(lease: Lease, kind: 'input' | 'canvas', origin: Element | null, finished: boolean) {
    clearFocus();
    if (!current(lease)) return false;
    const sequence = ++focusSequence;
    focusLease = { sequence, lease, origin, finished };
    store.setState({ focus: Object.freeze({ sequence, receipt: lease.receipt, nodeId: lease.nodeId, kind }) });
    return true;
  }
  function terminal(lease: Lease, value: string | null, restore: boolean) {
    if (busy || reading || cleaning || lease.consumed || active !== lease || !current(lease)) return false;
    const origin = focusEnvironment().active;
    busy = true;lease.consumed = true;lease.composing = false;lease.queuedBlur = false;
    active = null;executing = lease;clearFocus();
    // Consume before native dispatch and before input removal can emit blur.
    store.setState({ rename: null, focus: null });
    let accepted = false, retained = false;
    try {
      const operation: CanvasPrototypeFlowOperation = Object.freeze({ sectionToken: lease.token,
        signal: lease.controller.signal, isCurrent: () => current(lease) });
      accepted = lease.engine.finish(lease.token, value, operation) === true && current(lease);
      if (accepted && restore) retained = requestFocus(lease, 'canvas', origin, true);
      return accepted;
    } catch (error) { reportError(error);return false; }
    finally {
      if (executing === lease) executing = null;
      if (!retained) retire(lease);
      busy = false;requested = true;cleanup();store.getState().publish();
    }
  }
  function action(nodeId: string, command: 'select' | 'preview') {
    if (busy || reading || cleaning || !store.getState().beforeDrag()) return false;
    // A new gesture supersedes only the finished field's pending focus. Retire
    // it before native selection preparation can announce an idle cancellation.
    if (focusLease?.finished) { clearFocus();cleanup(); }
    const owner = engine, stamp = epoch, snapshot = store.getState().snapshot;
    if (!owner || !snapshot?.visible || !snapshot.badges.some(badge => badge.nodeId === nodeId)) return false;
    busy = true;
    try {
      const result = owner[command](nodeId);
      return (result === undefined || result === true) && engine === owner && epoch === stamp;
    } catch (error) { reportError(error);return false; }
    finally { busy = false;requested = true;cleanup();store.getState().publish(); }
  }
  const store = createStore<CanvasPrototypeFlowsState>((set, get) => ({
    snapshot: null, rename: null, focus: null,
    connect(next) { reset();engine = next;set({ snapshot: null });get().publish(); },
    disconnect() { reset();engine = null;requested = false;set({ snapshot: null }); },
    cancel() {
      // Native selection preparation can cancel its old scope before open()
      // returns a lease. An idle notification must not reject that opening.
      if (!active && !executing && !focusLease) return;
      const lease = active;
      if (lease && !busy && !reading && !cleaning && current(lease)) terminal(lease, null, false);
      else reset();
    },
    publish() {
      if (busy || reading || cleaning) { requested = true;queuePublish();return; }
      reading = true;requested = false;
      try {
        if (active && !current(active)) drop(active);
        if (focusLease && !current(focusLease.lease)) clearFocus();
        const owner = engine, stamp = epoch;
        if (!owner) { if (get().snapshot) set({ snapshot: null });return; }
        const value = owner.snapshot();
        if (owner !== engine || stamp !== epoch) return;
        const snapshot = value ? presentation(value) : null;
        if (owner !== engine || stamp !== epoch) return;
        if (active && !current(active)) drop(active);
        if (focusLease && !current(focusLease.lease)) clearFocus();
        if (owner !== engine || stamp !== epoch) return;
        if (JSON.stringify(snapshot) !== JSON.stringify(get().snapshot)) set({ snapshot });
      } catch (error) {
        reportError(error);reset();set({ snapshot: null });
      } finally { reading = false;cleanup();queuePublish(); }
    },
    begin(nodeId) {
      if (busy || reading || cleaning) return false;
      if (active && current(active) && active.nodeId === nodeId) return true;
      if (active && !get().beforeDrag()) return false;
      const owner = engine, stamp = epoch, snapshot = get().snapshot;
      if (!owner || !snapshot?.visible || !snapshot.badges.some(badge => badge.nodeId === nodeId && badge.editable)) return false;
      const origin = focusEnvironment().active;
      busy = true;
      let opening: ReturnType<CanvasPrototypeFlowsEngine['open']> = null;
      try {
        clearFocus();opening = owner.open(nodeId);
        if (!opening || typeof opening.token !== 'string' || !opening.token || opening.nodeId !== nodeId || typeof opening.name !== 'string') {
          if (opening && typeof opening.token === 'string' && opening.token) owner.release(opening.token);
          return false;
        }
        if (owner !== engine || stamp !== epoch) { owner.release(opening.token);return false; }
        const lease: Lease = { engine: owner, epoch: stamp, token: opening.token,
          receipt: `canvas-flow-ui-${++receiptSequence}`, nodeId, controller: new AbortController(),
          consumed: false, released: false, composing: false, queuedBlur: false };
        active = lease;
        if (!current(lease)) { drop(lease);return false; }
        set({ rename: Object.freeze({ receipt: lease.receipt, nodeId, draft: opening.name }) });
        if (!requestFocus(lease, 'input', origin, false) || !current(lease)) { drop(lease);return false; }
        return get().rename?.receipt === lease.receipt;
      } catch (error) { reportError(error);if (active) drop(active);return false; }
      finally { busy = false;requested = true;cleanup();get().publish(); }
    },
    draft(receipt, value) {
      if (busy || reading || cleaning || typeof value !== 'string') return false;
      const lease = own(receipt);if (!lease) return false;
      const rename = get().rename!;
      if (rename.draft !== value) set({ rename: Object.freeze({ ...rename, draft: value }) });
      return true;
    },
    composition(receipt, composing, value) {
      if (busy || reading || cleaning || typeof composing !== 'boolean' || !get().draft(receipt, value)) return false;
      const lease = own(receipt);if (!lease) return false;
      if (composing) { if (!lease.composing) lease.queuedBlur = false;lease.composing = true;return true; }
      lease.composing = false;
      if (lease.queuedBlur) { lease.queuedBlur = false;return terminal(lease, get().rename!.draft, false); }
      return true;
    },
    finish(receipt, reason, value) {
      if (busy || reading || cleaning || typeof value !== 'string' || !['blur', 'enter', 'escape'].includes(reason)) return false;
      const lease = own(receipt);if (!lease) return false;
      if (lease.composing) {
        if (reason !== 'blur') return false;
        get().draft(receipt, value);lease.queuedBlur = true;return true;
      }
      return terminal(lease, reason === 'escape' ? null : value, reason !== 'blur');
    },
    beforeDrag() {
      if (busy || reading || cleaning) return false;
      const lease = active;if (!lease) return true;
      if (!current(lease)) { drop(lease);return false; }
      if (lease.composing) return false;
      return terminal(lease, get().rename!.draft, false);
    },
    pan(pointer) {
      if (busy || reading || cleaning) return false;
      const scalars = pointerScalars(pointer), owner = engine, stamp = epoch;
      if (!scalars || !owner || !get().snapshot?.visible) return false;
      // Native camera gestures do not consume, settle, or replace a field lease.
      busy = true;
      try { return owner.pan(scalars) === true && engine === owner && epoch === stamp; }
      catch (error) { reportError(error);return false; }
      finally { busy = false;requested = true;cleanup();get().publish(); }
    },
    beginDrag(nodeId, pointer) {
      const scalars = pointerScalars(pointer);
      if (!scalars || scalars.button !== 0 || !get().beforeDrag()) return false;
      const owner = engine, stamp = epoch, snapshot = get().snapshot;
      if (!owner || !snapshot?.visible || !snapshot.badges.some(badge => badge.nodeId === nodeId && badge.editable)) return false;
      busy = true;
      try { return owner.beginDrag(nodeId, scalars) === true && engine === owner && epoch === stamp; }
      catch (error) { reportError(error);return false; }
      finally { busy = false;requested = true;cleanup();get().publish(); }
    },
    select: nodeId => action(nodeId, 'select'), preview: nodeId => action(nodeId, 'preview'),
    isFocusCurrent(sequence) {
      const held = focusLease;
      return !!held && held.sequence === sequence && get().focus?.sequence === sequence && current(held.lease);
    },
    canApplyFocus(sequence) {
      const held = focusLease;if (!held || !get().isFocusCurrent(sequence)) return false;
      const environment = focusEnvironment();
      return (!environment.active || environment.active === environment.body || environment.active === held.origin)
        && get().isFocusCurrent(sequence);
    },
    consumeFocus(sequence) {
      if (focusLease?.sequence !== sequence) return;
      clearFocus();cleanup();
    },
  }));
  return store;
}

export const canvasPrototypeFlowsStore = createCanvasPrototypeFlowsStore();
