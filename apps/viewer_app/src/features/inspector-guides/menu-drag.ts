import type { StoreApi } from 'zustand';
import type { GuidesState } from './store';
import type { GuideMenu } from './types';

interface CaptureTarget {
  setPointerCapture(id: number): void;
  hasPointerCapture(id: number): boolean;
  releasePointerCapture(id: number): void;
}
const owners = new WeakMap<CaptureTarget, object>();

/** One captured opening owns its pointer; retired terminals cannot release a successor. */
export function createGuideMenuDrag(store: StoreApi<GuidesState>) {
  let drag: { token: string; menu: GuideMenu; pointer: number; x: number; y: number;
    left: number; top: number; width: number; height: number; target: CaptureTarget; owner: object; carrier: 'settings' | 'variables' } | null = null;
  const current = () => drag && store.getState().token === drag.token && store.getState().menu === drag.menu;
  const end = (pointer?: number, menu?: GuideMenu) => {
    if (!drag || pointer !== undefined && pointer !== drag.pointer || menu && menu !== drag.menu) return;
    const held = drag;drag = null;
    if (owners.get(held.target) !== held.owner) return;
    owners.delete(held.target);
    try { if (held.target.hasPointerCapture(held.pointer)) held.target.releasePointerCapture(held.pointer); }
    catch { /* The carrier may already have detached. */ }
  };
  const unsubscribe = store.subscribe(() => { if (drag && !current()) end(); });
  return {
    begin(target: CaptureTarget, pointer: number, x: number, y: number, rect: { left: number; top: number; width: number; height: number }, carrier: 'settings' | 'variables' = 'settings') {
      end();const state = store.getState(), menu = state.menu;
      if (!state.token || !menu || (carrier === 'variables' ? menu.kind !== 'variables' : menu.kind !== 'settings' && !menu.parent)
        || ![pointer, x, y, rect.left, rect.top, rect.width, rect.height].every(Number.isFinite)) return false;
      const owner = {};drag = { token: state.token, menu, pointer, x, y, left: rect.left, top: rect.top,
        width: rect.width, height: rect.height, target, owner, carrier };owners.set(target, owner);
      try { target.setPointerCapture(pointer); }
      catch { end();return false; }
      return true;
    },
    move(pointer: number, x: number, y: number, viewport: { width: number; height: number }) {
      const held = drag;if (!held || held.pointer !== pointer || ![x, y, viewport.width, viewport.height].every(Number.isFinite)) return false;
      const left = Math.max(12, Math.min(Math.max(12, viewport.width - held.width - 12), held.left + x - held.x));
      const top = Math.max(12, Math.min(Math.max(12, viewport.height - held.height - 12), held.top + y - held.y));
      if (!current() || !store.getState().moveMenu(held.token, held.menu, left, top, held.carrier)) { end();return false; }
      return true;
    },
    end,
    cancel() { const active = !!current();end();return active; },
    dispose() { end();unsubscribe(); },
  };
}
