import type { StoreApi } from 'zustand/vanilla';
import type { TypographyState } from './store';

// The Inspector and the Edit text style dialog have separate stores. Bind
// movement to the field that started the gesture, even inside a portal.
export function installTypographyScrub(store: StoreApi<TypographyState>, view: Window) {
  const scrub = store.getState().scrub;
  if (!scrub) return;
  const current = () => store.getState().scrub === scrub;
  const move = (event: PointerEvent) => {
    if (current() && store.getState().moveScrub(event.pointerId, event.clientX, event.shiftKey, event.altKey)) {
      event.preventDefault();
    }
  };
  const end = (event: PointerEvent) => {
    if (!current() || event.pointerId !== scrub.pointerId) return;
    if (event.type === 'pointerup') move(event);
    if (current()) store.getState().finishScrub(scrub.pointerId, event.type === 'pointercancel');
  };
  const cancel = () => {
    if (current()) store.getState().finishScrub(scrub.pointerId, true);
  };
  const key = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !current()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    cancel();
  };
  view.addEventListener('pointermove', move, { passive: false });
  view.addEventListener('pointerup', end);
  view.addEventListener('pointercancel', end);
  view.addEventListener('blur', cancel);
  view.addEventListener('keydown', key, true);
  const unsubscribe = store.subscribe(() => {
    if (current()) return;
    unsubscribe();
    view.removeEventListener('pointermove', move);
    view.removeEventListener('pointerup', end);
    view.removeEventListener('pointercancel', end);
    view.removeEventListener('blur', cancel);
    view.removeEventListener('keydown', key, true);
  });
}
