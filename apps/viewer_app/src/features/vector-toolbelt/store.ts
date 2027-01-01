import { createStore } from 'zustand/vanilla';
import { detachedVectorToolbeltDescriptor, sameVectorToolbeltOwner } from './policy';
import type { VectorOffsetJoin, VectorToolbeltCancelOptions, VectorToolbeltContext, VectorToolbeltDescriptor, VectorToolbeltEngine, VectorToolbeltKind, VectorToolbeltOpenOptions, VectorToolbeltOperation, VectorToolbeltSession } from './types';
interface FocusRequest { readonly id: number; readonly target: 'input' | 'return'; readonly origin: Element | null }
interface VectorToolbeltState {
  ready: boolean; scope: VectorToolbeltContext | null; active: VectorToolbeltDescriptor | null; numberDraft: string; error: string; focus: FocusRequest | null;
  connect(engine: VectorToolbeltEngine): void; disconnect(): void; publish(): void;
  open(kind: VectorToolbeltKind, options?: VectorToolbeltOpenOptions): boolean;
  cancel(options?: VectorToolbeltCancelOptions): boolean; confirm(): boolean; session(): VectorToolbeltSession | null;
  setValue(value: number): void; setNumberDraft(value: string): void; settleNumberDraft(): void; setJoin(value: VectorOffsetJoin): void;
  returnFocus(): HTMLElement | null; canApplyFocus(id: number): boolean; consumeFocus(id: number): void;
}
export function createVectorToolbeltStore({focusEnvironment = () => ({activeElement: typeof document === 'undefined' ? null : document.activeElement, body: typeof document === 'undefined' ? null : document.body})}: {focusEnvironment?: () => {activeElement: Element | null; body: Element | null}} = {}) {
  let engine: VectorToolbeltEngine | null = null, generation = 0, focusId = 0, opener: HTMLElement | null = null;
  return createStore<VectorToolbeltState>()((set, get) => {
    const focusRequest = (target: FocusRequest['target']): FocusRequest => Object.freeze({id: ++focusId, target, origin: focusEnvironment().activeElement});
    function retire(quiet: boolean, restoreFocus: boolean) {
      const owner = engine, previous = get().active, focus = previous && restoreFocus ? focusRequest('return') : null;
      ++generation; set({active: null, numberDraft: '', error: '', focus});
      // Retire UI before rollback can synchronously publish native surfaces.
      if (previous) owner?.cancel(previous.id, {quiet});
      return !!previous;
    }
    function publish() {
      const owner = engine; if (!owner) return;
      const scope = Object.freeze({...owner.context()}), previous = get().scope;
      if (owner !== engine) return;
      const changedOwner = !!previous && !sameVectorToolbeltOwner(previous, scope);
      if (changedOwner || !scope.available && (previous?.available !== false || get().active || get().focus || get().error)) retire(true, false);
      if (owner !== engine) return;
      if (!previous || previous.available !== scope.available || !sameVectorToolbeltOwner(previous, scope)) set({scope});
      const active = get().active; if (!active || !scope.available) return;
      const ticket = generation, next = detachedVectorToolbeltDescriptor(owner.read(active.id));
      if (owner !== engine || ticket !== generation || get().active?.id !== active.id) return;
      if (!next || next.id !== active.id || next.kind !== active.kind) { retire(true, false); return; }
      // Control drafts stay UI-owned across native preview publications.
      if (next.canConfirm !== active.canConfirm) set({active: Object.freeze({...active, canConfirm: next.canConfirm})});
    }
    function operation(owner: VectorToolbeltEngine, scope: VectorToolbeltContext, ticket: number): VectorToolbeltOperation {
      return Object.freeze({...scope, isCurrent() {
        if (owner !== engine || generation !== ticket) return false;
        const live = owner.context(); return live.available && sameVectorToolbeltOwner(scope, live);
      }});
    }
    function preview(value: number, join?: VectorOffsetJoin, keepDraft = false) {
      publish(); const owner = engine, scope = get().scope, active = get().active;
      if (!owner || !scope?.available || !active || !Number.isFinite(value)) return;
      const ticket = generation, op = operation(owner, scope, ticket);
      try {
        const next = detachedVectorToolbeltDescriptor(owner.preview(active.id, Object.freeze({value, join: join ?? active.join}), op));
        if (!op.isCurrent() || get().active?.id !== active.id) return;
        if (!next || next.id !== active.id || next.kind !== active.kind) { retire(true, false); return; }
        set({active: next, ...(!keepDraft ? {numberDraft: String(next.value)} : {}), error: ''});
      } catch (error) {
        if (!op.isCurrent() || get().active?.id !== active.id) return;
        set({error: error instanceof Error ? error.message : 'The vector preview could not be updated.'}); owner.failed?.(error);
      }
    }
    return {
      ready: false, scope: null, active: null, numberDraft: '', error: '', focus: null,
      connect(owner) { retire(true, false); engine = owner; opener = null; set({ready: true, scope: null}); publish(); },
      disconnect() { retire(true, false); engine = null; opener = null; set({ready: false, scope: null}); }, publish,
      open(kind, {returnFocus = null} = {}) {
        if (kind !== 'simplify' && kind !== 'offset') return false;
        publish(); const owner = engine; if (!owner || !get().scope?.available) return false;
        retire(true, false); const ticket = generation; opener = returnFocus;
        try { owner.beforeOpen(); }
        catch (error) { if (owner === engine && generation === ticket) { retire(true, false);owner.failed?.(error); } return false; }
        publish(); const scope = get().scope;
        if (owner !== engine || generation !== ticket || !scope?.available) return false;
        const op = operation(owner, scope, ticket);
        try {
          const active = detachedVectorToolbeltDescriptor(owner.begin(kind, op));
          if (!active || active.kind !== kind || !op.isCurrent()) { if (active) owner.cancel(active.id, {quiet: true}); return false; }
          set({active, numberDraft: String(active.value), error: '', focus: focusRequest('input')});
          if (!op.isCurrent() || get().active?.id !== active.id) return false;
          preview(active.value, active.join); return get().active?.id === active.id;
        } catch (error) { if (op.isCurrent()) { retire(true, false); owner.failed?.(error); } return false; }
      },
      cancel({quiet = false, restoreFocus = true} = {}) { return get().active ? retire(quiet, restoreFocus) : false; },
      confirm() {
        publish(); const owner = engine, scope = get().scope, active = get().active;
        if (!owner || !scope?.available || !active?.canConfirm) return false;
        const ticket = generation, op = operation(owner, scope, ticket), focus = focusRequest('return');
        // A consumed UI does not revoke this synchronous native commit. A new
        // open/disconnect still increments generation and fences it normally.
        set({active: null, numberDraft: '', error: '', focus: null});
        try {
          if (!op.isCurrent()) return false;
          const result = owner.confirm(active.id, op);
          if (!result) owner.cancel(active.id, {quiet: true});
          if (op.isCurrent()) { generation++; if (result) set({focus}); }
          return result;
        } catch (error) { if (op.isCurrent()) { generation++; owner.cancel(active.id, {quiet: true}); owner.failed?.(error); } return false; }
      },
      session() { publish(); const active = get().active; return active ? Object.freeze({id: active.id, kind: active.kind}) : null; },
      setValue: value => preview(value),
      setNumberDraft(value) {
        publish(); if (get().active?.kind !== 'offset') return;
        set({numberDraft: value, error: ''}); if (value.trim() && Number.isFinite(Number(value))) preview(Number(value), undefined, true);
      },
      settleNumberDraft() { const active = get().active; if (active) set({numberDraft: String(active.value)}); },
      setJoin(join) { const active = get().active; if (active?.kind === 'offset') preview(active.value, join === 'round' ? 'round' : 'miter'); },
      returnFocus: () => opener,
      canApplyFocus(id) { const request = get().focus; if (!request || request.id !== id) return false; const {activeElement, body} = focusEnvironment(); return !activeElement || activeElement === body || activeElement === request.origin || !activeElement.isConnected; },
      consumeFocus(id) { if (get().focus?.id === id) set({focus: null}); },
    };
  });
}
export const vectorToolbeltStore = createVectorToolbeltStore();
