import type { StoreApi } from 'zustand/vanilla';
import type { StrokeState } from './store';
import type { StrokeFieldCallbacks } from './components/atoms/StrokeField';

/** Per-mounted-carrier callback closure. A controller can finish only sessions it
 * began; teardown cannot cancel a newer controller editing the same field. The
 * host supplies native pointer leases and scoped focus/placement independently. */
export function createStrokeFieldController(store: StoreApi<StrokeState>, token: string,
  scrub: StrokeFieldCallbacks['scrub']): StrokeFieldCallbacks & { dispose(): void } {
  const sessions = new Map<string, number>();
  const retainedFocus = new Set<string>();
  let disposed = false;
  return {
    scrub(id, event) { return !disposed && store.getState().sectionToken === token && scrub(id, event); },
    field(id, event) {
      if (disposed || store.getState().sectionToken !== token) return false;
      if (event.kind === 'focus') {
        retainedFocus.delete(id);
        const session = store.getState().begin(token, id);
        if (session !== null) sessions.set(id, session);
        return session !== null;
      }
      if (event.kind === 'blur') retainedFocus.delete(id);
      let session = sessions.get(id), edit = store.getState().edit;
      // Enter/Escape ends the native transaction while this exact input keeps
      // focus. Its next input or arrow starts a new gesture from the ACKed record.
      // Unfocused, retired and foreign-controller callbacks cannot restart one.
      const resume = event.kind === 'input' || event.kind === 'composition-start'
        || event.kind === 'key' && ['ArrowUp', 'ArrowDown'].includes(event.event.key) && !event.event.nativeEvent.isComposing;
      if (session === undefined && !edit && retainedFocus.has(id) && resume) {
        const next = store.getState().begin(token, id);if (next === null) return false;
        retainedFocus.delete(id);sessions.set(id, next);session = next;edit = store.getState().edit;
      }
      if (session === undefined || edit?.id !== session || edit.field !== id) return false;
      if (event.kind === 'input') return store.getState().input(token, session, event.value, event.composing === true);
      if (event.kind === 'composition-start') return store.getState().input(token, session, event.value, true);
      if (event.kind === 'composition-end') return store.getState().input(token, session, event.value, false);
      if (event.kind === 'blur' || event.kind === 'key' && ['Enter', 'Escape'].includes(event.event.key)) {
        if (edit.composing || event.kind === 'key' && event.event.nativeEvent.isComposing) return false;
        const reason = event.kind === 'key' ? event.event.key === 'Enter' ? 'enter' : 'escape' : 'blur';
        const result = store.getState().finish(token, session, reason);sessions.delete(id);
        const accepted = result?.status === 'unchanged' || result?.accepted === true && ['committed', 'cancelled'].includes(result.status);
        if (accepted && event.kind === 'key' && store.getState().sectionToken === token) retainedFocus.add(id);
        return accepted;
      }
      if (event.kind === 'key' && !event.event.nativeEvent.isComposing && !edit.composing
        && ['ArrowUp', 'ArrowDown'].includes(event.event.key) && !event.event.metaKey && !event.event.ctrlKey) {
        return store.getState().step(token, session, event.event.key === 'ArrowUp' ? 1 : -1,
          { shift: event.event.shiftKey, alt: event.event.altKey });
      }
      return false;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      const edit = store.getState().edit;
      if (edit && sessions.get(edit.field) === edit.id) store.getState().finish(token, edit.id, 'cancel');
      sessions.clear();
      retainedFocus.clear();
    },
  };
}
