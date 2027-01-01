import type { PointerEvent as ReactPointerEvent } from 'react';
import type { StoreApi } from 'zustand/vanilla';
import { numericScrubSpeedMultiplier, scrubStep } from '../../../viewer-app/numeric-scrub-utils.js';
import { strokeFields, type StrokeState } from './store';
import type { StrokeFieldId } from './types';

/** Captured scalar gesture only. The native engine authors complete records and
 * determines commit/cancel. A retired pointer cannot finish a replacement edit. */
export function createStrokePointerController(store: StoreApi<StrokeState>, token: string, win: Window) {
  let disposed = false;
  let held: { id: number; pointer: number; field: StrokeFieldId; handle: HTMLElement;
    initial: number; start: number; last: number; weighted: number; active: boolean; lost(): void } | null = null;
  const current = () => !disposed && store.getState().sectionToken === token;
  function finish(cancel: boolean) {
    const previous = held;if (!previous) return;held = null;
    previous.handle.removeEventListener('lostpointercapture', previous.lost);
    previous.handle.classList.remove('is-active');
    try { if (previous.handle.hasPointerCapture(previous.pointer)) previous.handle.releasePointerCapture(previous.pointer); } catch { /* detached */ }
    if (store.getState().sectionToken === token && store.getState().edit?.id === previous.id) {
      store.getState().finish(token, previous.id, cancel ? 'pointer-cancel' : 'pointer-up');
    }
  }
  function move(event: PointerEvent) {
    const gesture = held;if (!gesture || gesture.pointer !== event.pointerId) return;
    if (!current() || store.getState().edit?.id !== gesture.id) { finish(true);return; }
    const delta = event.clientX - gesture.last;gesture.last = event.clientX;
    gesture.weighted += delta * numericScrubSpeedMultiplier(delta);
    gesture.active ||= Math.abs(event.clientX - gesture.start) >= 3;
    if (gesture.active) {
      gesture.handle.classList.add('is-active');
      store.getState().input(token, gesture.id, Math.max(0, gesture.initial + gesture.weighted * scrubStep(event, 1)));
    }
    event.preventDefault();
  }
  const end = (event: PointerEvent) => {
    const gesture = held;
    if (!gesture || event.pointerId !== gesture.pointer) return;
    if (event.type === 'pointerup' && Number.isFinite(event.clientX) && event.clientX !== gesture.last) move(event);
    if (held === gesture) finish(event.type === 'pointercancel');
  };
  const blur = () => finish(true);
  const key = (event: KeyboardEvent) => { if (held && event.key === 'Escape') { event.preventDefault();event.stopImmediatePropagation();finish(true); } };
  win.addEventListener('pointermove', move, { passive: false });win.addEventListener('pointerup', end);
  win.addEventListener('pointercancel', end);win.addEventListener('blur', blur);win.addEventListener('keydown', key, true);
  const unsubscribe = store.subscribe(state => { if (held && (state.sectionToken !== token || state.edit?.id !== held.id)) finish(true); });
  return {
    begin(field: StrokeFieldId, event: ReactPointerEvent<HTMLElement>) {
      if (!current() || event.button !== 0) return false;
      const descriptor = strokeFields(store.getState().snapshot).find(value => value.id === field);
      if (!descriptor?.scrubbable || descriptor.value === null) return false;
      finish(true);const id = store.getState().begin(token, field, 'scrub');if (id === null || !current()) return false;
      const handle = event.currentTarget, lost = () => finish(true);
      held = { id, pointer: event.pointerId, field, handle, initial: descriptor.value, start: event.clientX,
        last: event.clientX, weighted: 0, active: false, lost };
      handle.addEventListener('lostpointercapture', lost);
      try { handle.setPointerCapture(event.pointerId); } catch { /* window owns fallback */ }
      return true;
    },
    dispose() {
      if (disposed) return;finish(true);disposed = true;unsubscribe();
      win.removeEventListener('pointermove', move);win.removeEventListener('pointerup', end);
      win.removeEventListener('pointercancel', end);win.removeEventListener('blur', blur);win.removeEventListener('keydown', key, true);
    },
  };
}
