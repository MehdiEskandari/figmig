import { createStore } from 'zustand/vanilla';
import type { SelectionColorField, SelectionColorRowUi, SelectionColorsSnapshot } from './presentation-types';
import type { SelectionColorsCommand, SelectionColorsCompletion, SelectionColorsEngine, SelectionColorsFinish, SelectionColorsOperation, SelectionColorsUi } from './engine-types';

export interface SelectionColorsEdit { readonly id: number; readonly rowId: string; readonly field: SelectionColorField; readonly draft: string; readonly composing: boolean; readonly invalid: boolean; }
export interface SelectionColorsState {
  readonly ready: boolean; readonly sectionToken: string | null; readonly snapshot: SelectionColorsSnapshot | null;
  readonly edit: SelectionColorsEdit | null; readonly ui: SelectionColorsUi;
  connect(engine: SelectionColorsEngine): void; disconnect(): void; publish(): void;
  current(token: string): boolean;
  begin(token: string, key: string, field: SelectionColorField): number | null;
  input(token: string, id: number, draft: string, composing?: boolean): boolean;
  step(token: string, id: number, key: string, shift: boolean): boolean;
  finish(token: string, id: number, reason: SelectionColorsFinish): SelectionColorsCompletion | null;
  command(token: string, key: string, kind: SelectionColorsCommand, anchor: HTMLElement): boolean;
  disclose(token: string, open: boolean): boolean;
}
function detached<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return Object.freeze(value.map(detached)) as T;
  return Object.freeze(Object.fromEntries(Object.entries(value).map(([key, item]) => [key, detached(item)]))) as T;
}
export function createSelectionColorsStore({report = (error: unknown) => console.warn('Selection colors failed', error)} = {}) {
  type Owner = { engine: SelectionColorsEngine; token: string; abort: AbortController };
  let engine: SelectionColorsEngine | null = null, owner: Owner | null = null;
  let session: {owner: Owner; token: string; id: number} | null = null;
  let sequence = 0, connectionRevision = 0, busy = false, publishing = false, pending = false;
  return createStore<SelectionColorsState>()((set, get) => {
    const live = (candidate: Owner) => owner === candidate && !candidate.abort.signal.aborted && candidate.engine.isCurrent(candidate.token);
    const operation = (candidate: Owner): SelectionColorsOperation => Object.freeze({sectionToken: candidate.token, signal: candidate.abort.signal, isCurrent: () => live(candidate)});
    function retire() {
      const candidate = owner, held = session, edit = get().edit;session = null;
      if (candidate && held && edit) try { candidate.engine.finish(held.token, edit.draft, 'cancel', operation(candidate)); } catch (error) { report(error); }
      if (owner === candidate) { owner = null;set({sectionToken: null, snapshot: null, edit: null}); }
      candidate?.abort.abort();if (candidate) try { candidate.engine.release(candidate.token); } catch (error) { report(error); }
    }
    function current(token: string) {
      if (!owner || owner.token !== token) return false;
      try { if (live(owner)) return true; } catch (error) { report(error); }
      retire();return false;
    }
    function publish() {
      if (busy || publishing) { pending = true;return; }publishing = true;
      try {
        if (owner) current(owner.token);
        const revision = connectionRevision, connected = engine;
        if (!owner && connected) {
          const token = connected.capture();
          if (token && revision === connectionRevision && connected === engine && !owner) owner = {engine: connected, token, abort: new AbortController()};
          else if (token) connected.release(token);
        }
        const candidate = owner;if (!candidate || !live(candidate)) return;
        const snapshot = candidate.engine.read(candidate.token, get().ui);
        if (owner !== candidate) return;
        if (!snapshot || !live(candidate)) { retire();return; }
        set({sectionToken: candidate.token, snapshot: detached(snapshot)});
      } catch (error) { retire();report(error); }
      finally { publishing = false;if (pending) {pending = false;queueMicrotask(publish);} }
    }
    function action<T>(run: () => T, fallback: T): T {
      if (busy) return fallback;const original = owner;busy = true;
      try { return run(); } catch (error) { if (owner === original) retire();report(error);return fallback; }
      finally { busy = false;if (pending) {pending = false;publish();} }
    }
    function terminal(token: string, id: number, reason: SelectionColorsFinish) {
      const held = session, edit = get().edit;
      if (!held || held.id !== id || held.owner.token !== token || !edit) return null;
      if (!current(token)) return null;
      session = null;set({edit: null});
      const result = held.owner.engine.finish(held.token, edit.draft, edit.composing ? 'cancel' : reason, operation(held.owner));
      if (owner !== held.owner || !current(token)) return null;
      publish();return result;
    }
    const settled = (result: SelectionColorsCompletion | null) => !!result?.accepted && ['committed', 'unchanged'].includes(result.status);
    return {
      ready: false, sectionToken: null, snapshot: null, edit: null, ui: Object.freeze({open: null}),
      connect(next) { if (engine === next) {publish();return;}const revision = ++connectionRevision;retire();if (revision !== connectionRevision) return;engine = next;set({ready: true});publish(); },
      disconnect() { const revision = ++connectionRevision;engine = null;retire();if (revision === connectionRevision) set({ready: false}); },
      current, publish,
      begin(token, key, field) { return action(() => {
        if (!current(token)) return null;
        const row = get().snapshot?.rows.find(row => row.key === key);if (!row?.[field].enabled) return null;
        const candidate = owner!, ticket = candidate.engine.prepareField(token, key, field, operation(candidate));if (!ticket) return null;
        try {
          const edit = get().edit;if (edit && !settled(terminal(token, edit.id, 'blur')) || !current(token)) return null;
          const started = candidate.engine.beginPrepared(ticket, operation(candidate));if (!started) return null;
          if (!live(candidate)) {candidate.engine.finish(started.sessionToken, started.value, 'cancel', operation(candidate));return null;}
          const id = ++sequence;session = {owner: candidate, token: started.sessionToken, id};
          set({edit: Object.freeze({id, rowId: row.id, field, draft: started.value, composing: false, invalid: false})});publish();return id;
        } finally {candidate.engine.releaseCommand(ticket);}
      }, null); },
      input(token, id, draft, composing = false) {return action(() => {
        const held = session;if (!held || held.id !== id || !current(token)) return false;
        set({edit: Object.freeze({...get().edit!, draft, composing})});if (composing) return true;
        const result = held.owner.engine.preview(held.token, draft, operation(held.owner));
        if (session !== held || !current(token)) return false;
        set({edit: Object.freeze({...get().edit!, invalid: !result.valid})});publish();return result.accepted && result.valid;
      }, false);},
      step(token, id, key, shift) {return action(() => {
        const held = session, edit = get().edit;
        if (!held || held.id !== id || !edit || edit.field !== 'opacity' || edit.composing || !current(token)) return false;
        const result = held.owner.engine.step(held.token, edit.draft, {key, shiftKey: shift}, operation(held.owner));
        if (!result || session !== held || !current(token)) return false;
        set({edit: Object.freeze({...edit, draft: result.draft, invalid: false})});publish();return true;
      }, false);},
      finish(token, id, reason) {return action(() => terminal(token, id, reason), null);},
      command(token, key, kind, anchor) {return action(() => {
        if (!current(token) || !anchor.isConnected) return false;
        const row = get().snapshot?.rows.find(row => row.key === key);if (!row?.controls[kind]) return false;
        const candidate = owner!, revision = connectionRevision;
        const ticket = candidate.engine.prepareCommand(token, key, kind, operation(candidate));if (!ticket) return false;
        try {
          const edit = get().edit;if (edit && !settled(terminal(token, edit.id, 'blur')) || !current(token)) return false;
          const result = candidate.engine.executeCommand(ticket, anchor, operation(candidate));publish();
          return result && revision === connectionRevision;
        } finally {candidate.engine.releaseCommand(ticket);}
      }, false);},
      disclose(token, open) {return action(() => {
        if (!current(token) || get().snapshot?.disclosure.fixedOpen) return false;
        const edit = get().edit;if (edit && !settled(terminal(token, edit.id, 'blur')) || !current(token)) return false;
        set({ui: Object.freeze({open})});return true;
      }, false);},
    };
  });
}
export function selectionColorRowUi(state: SelectionColorsState): Readonly<Record<string, SelectionColorRowUi>> {
  const edit = state.edit;if (!edit) return {};
  return {[edit.rowId]: {[edit.field === 'hex' ? 'hexDraft' : 'opacityDraft']: edit.draft,
    composing: edit.composing ? edit.field : null, invalid: edit.invalid ? edit.field : null}};
}
