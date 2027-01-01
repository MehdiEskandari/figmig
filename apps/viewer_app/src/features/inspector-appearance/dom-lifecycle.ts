import type { StoreApi } from 'zustand';
import type { AppearanceState } from './store';
import { createPositionScrubPointerLock } from '../inspector-position/scrub-pointer-lock';
const captureOwners = new WeakMap<HTMLElement, object>();
/** A single gesture owns its browser capture/lock/listeners; its token owns no DOM. */
export function installAppearanceScrub({ store, root, window: windowRef, document: documentRef }: { store: StoreApi<AppearanceState>; root: HTMLElement; window: Window; document: Document }) {
  const scrub = store.getState().scrub;
  if (!scrub) return () => {};
  const target = root.querySelector<HTMLElement>(`[data-inspector-appearance-scrub="${scrub.target}"]`), owner = {};
  let disposed = false, unsubscribe = () => {};
  const current = () => store.getState().scrub?.sequence === scrub.sequence;
  if (target) captureOwners.set(target, owner);
  const lock = target ? createPositionScrubPointerLock({ target, document: documentRef, isCurrent: current,
    onLost: () => { if (current()) store.getState().finishScrub(scrub.pointerId, true); } }) : null;
  function dispose() {
    if (disposed) return;disposed = true;unsubscribe();
    windowRef.removeEventListener('pointermove', move);windowRef.removeEventListener('mousemove', mouse);
    windowRef.removeEventListener('pointerup', end);windowRef.removeEventListener('pointercancel', end);
    windowRef.removeEventListener('keydown', key, true);windowRef.removeEventListener('blur', cancel);
    lock?.dispose();
    if (target && captureOwners.get(target) === owner) {
      captureOwners.delete(target);try { if (target.hasPointerCapture(scrub!.pointerId)) target.releasePointerCapture(scrub!.pointerId); } catch { /* Detached source. */ }
    }
  }
  function cancel() { if (current()) store.getState().finishScrub(scrub!.pointerId, true);dispose(); }
  function update(event: MouseEvent, locked: boolean) {
    if (!current()) return dispose();
    if (store.getState().moveScrub(scrub!.pointerId, event.clientX, event.clientY, { shiftKey: event.shiftKey, altKey: event.altKey, movementX: event.movementX, pointerLocked: locked })) {
      event.preventDefault();if (current() && store.getState().scrub?.active) lock?.request();
    }
  }
  function move(event: PointerEvent) { if (event.pointerId === scrub!.pointerId && (!target || documentRef.pointerLockElement !== target)) update(event, false); }
  function mouse(event: MouseEvent) { if (target && documentRef.pointerLockElement === target) update(event, true); }
  function end(event: PointerEvent) {
    if (!current() || event.pointerId !== scrub!.pointerId) return;
    const state = store.getState();
    if (event.type === 'pointerup' && (!target || documentRef.pointerLockElement !== target)
      && state.scrub?.x !== event.clientX) {
      state.moveScrub(event.pointerId, event.clientX, event.clientY, event);
    }
    if (current()) store.getState().finishScrub(event.pointerId, event.type === 'pointercancel');
  }
  function key(event: KeyboardEvent) { if (current() && event.key === 'Escape') { event.preventDefault();event.stopImmediatePropagation();cancel(); } }
  windowRef.addEventListener('pointermove', move, { passive: false });windowRef.addEventListener('mousemove', mouse, { passive: false });
  windowRef.addEventListener('pointerup', end);windowRef.addEventListener('pointercancel', end);windowRef.addEventListener('keydown', key, true);windowRef.addEventListener('blur', cancel);
  unsubscribe = store.subscribe(() => { if (!current()) dispose(); });
  if (!current()) dispose();return dispose;
}
/** Outside/scroll/resize invalidation never restores focus into a new external target. */
export function installAppearanceMenuDismissal({ store, root, portal, window: windowRef, document: documentRef }: { store: StoreApi<AppearanceState>; root: HTMLElement; portal: HTMLElement; window: Window; document: Document }) {
  const inside = (event: Event) => event.composedPath().some(value => value === root || value === portal);
  function outside(event: Event) { if (!inside(event)) store.getState().closeMenu(false, true); }
  function scroll(event: Event) { if (!event.composedPath().includes(portal)) store.getState().closeMenu(false, true); }
  function resize() { store.getState().closeMenu(false, true); }
  documentRef.addEventListener('pointerdown', outside, true);documentRef.addEventListener('scroll', scroll, true);windowRef.addEventListener('resize', resize);windowRef.addEventListener('blur', resize);
  return () => { documentRef.removeEventListener('pointerdown', outside, true);documentRef.removeEventListener('scroll', scroll, true);windowRef.removeEventListener('resize', resize);windowRef.removeEventListener('blur', resize); };
}
export function applyAppearanceFocus(store: StoreApi<AppearanceState>, root: HTMLElement, portal: HTMLElement, documentRef: Document) {
  const focus = store.getState().focus;if (!focus) return false;
  if (!store.getState().canApplyFocus(focus.sequence)) { store.getState().consumeFocus(focus.sequence);return false; }
  const selector = `[data-inspector-appearance-focus="${CSS.escape(focus.key)}"]`;
  const target = focus.key === 'canvas' ? documentRef.querySelector<HTMLElement>('.viewer-canvas-focus-target[role="application"]') : root.querySelector<HTMLElement>(selector) || portal.querySelector<HTMLElement>(selector);
  // The first commit can precede the portal's measured layout. Keep this
  // scoped ticket until its real target mounts; a newer intent replaces it.
  if (!target) return false;
  {
    target.focus({ preventScroll: true });
    if (focus.select && target.tagName === 'INPUT') (target as HTMLInputElement).select();
    if (focus.key.startsWith('option:') || focus.key.startsWith('variable:') || focus.key.startsWith('source:')) target.scrollIntoView({ block: 'nearest' });
  }
  store.getState().consumeFocus(focus.sequence);return !!target;
}
