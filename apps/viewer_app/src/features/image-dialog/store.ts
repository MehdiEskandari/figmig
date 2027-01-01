import { createStore } from 'zustand/vanilla';
import { boundedImageDialogNumber, imageVectorMode, sameImageDialogOwner, sameImageDialogSource } from './policy';
import type { ImageDialogCloseOptions, ImageDialogCommand, ImageDialogContext, ImageDialogEngine, ImageDialogKind, ImageDialogOpenOptions, ImageDialogSession, ImageVectorMode } from './types';
interface FocusRequest { readonly id: number; readonly target: 'prompt' | 'return'; readonly origin: Element | null }
interface ImageDialogState {
  ready: boolean; scope: ImageDialogContext | null; dialog: ImageDialogSession | null;
  prompt: string; vectorMode: ImageVectorMode; colorCount: number; threshold: number;
  busy: boolean; error: string; focus: FocusRequest | null;
  connect(engine: ImageDialogEngine): void; disconnect(): void; publish(): void;
  open(kind: ImageDialogKind, options?: ImageDialogOpenOptions): boolean;
  close(options?: ImageDialogCloseOptions): void; session(): ImageDialogSession | null;
  setPrompt(value: string, options?: { focus?: boolean }): void;
  setVectorMode(value: string): void; setColorCount(value: number): void; setThreshold(value: number): void;
  submit(): Promise<boolean>; returnFocus(): HTMLElement | null;
  canApplyFocus(id: number): boolean; consumeFocus(id: number): void;
}
const defaults = { prompt: '', vectorMode: 'full-color' as const, colorCount: 8, threshold: 50 };
export function createImageDialogStore({ focusEnvironment = () => ({ activeElement: typeof document === 'undefined' ? null : document.activeElement, body: typeof document === 'undefined' ? null : document.body }) }: { focusEnvironment?: () => { activeElement: Element | null; body: Element | null } } = {}) {
  let engine: ImageDialogEngine | null = null, generation = 0, sessionId = 0, focusId = 0, opener: HTMLElement | null = null;
  let pending: { ticket: number; kind: ImageDialogKind; committedSource: string | null } | null = null;
  return createStore<ImageDialogState>()((set, get) => {
    const requestFocus = (target: FocusRequest['target']): FocusRequest => Object.freeze({ id: ++focusId, target, origin: focusEnvironment().activeElement });
    function retire(resetDrafts: boolean, cancel: boolean) {
      const owner = engine, owned = !!get().dialog || !!pending;
      generation++; pending = null; opener = null;
      set({ dialog: null, busy: false, error: '', focus: null, ...(resetDrafts ? defaults : {}) });
      // Retire first so a synchronous native publication cannot revive it.
      if (cancel && owned) owner?.cancelOperation();
    }
    function publish() {
      const owner = engine; if (!owner) return;
      const next = Object.freeze({ ...owner.context() }), previous = get().scope;
      if (engine !== owner) return;
      if (!next.available || previous && !sameImageDialogOwner(previous, next)) {
        // A disabled player or closed unavailable host can publish frequently;
        // an unchanged retired owner has no UI work or draft left to repeat.
        if (previous && !previous.available && !next.available && sameImageDialogSource(previous, next) && !get().dialog && !pending) return;
        retire(true, true); if (engine === owner) set({ scope: next }); return;
      }
      if (previous && previous.sourceKey !== next.sourceKey) {
        const operation = get().dialog && pending ? owner.operation() : null;
        const ownCommit = pending && get().dialog?.kind === pending.kind && operation?.action === pending.kind
          && (operation.phase === 'committing' || operation.phase === 'committed');
        if (ownCommit && pending) pending.committedSource = next.sourceKey;
        else if (!pending || pending.committedSource !== next.sourceKey) { retire(true, true); if (engine === owner) set({ scope: next }); return; }
      }
      if (engine !== owner) return;
      if (!previous || !sameImageDialogSource(previous, next) || previous.available !== next.available) set({ scope: next });
      const dialog = get().dialog;
      if (dialog) { const operation = owner.operation(); set({ busy: !!pending || operation.action === dialog.kind && operation.phase !== 'idle' }); }
    }
    function edit(change: Partial<Pick<ImageDialogState, 'prompt' | 'vectorMode' | 'colorCount' | 'threshold'>>) {
      publish(); if (!get().dialog || get().busy) return false;
      set({ ...change, error: '' }); return true;
    }
    return {
      ready: false, scope: null, dialog: null, ...defaults, busy: false, error: '', focus: null,
      connect(owner) { retire(true, true); engine = owner; set({ ready: true, scope: null }); publish(); },
      disconnect() { retire(true, true); engine = null; set({ ready: false, scope: null }); }, publish,
      open(kind, { returnFocus = null } = {}) {
        publish(); const owner = engine, before = get().scope;
        if (!owner || !before?.available || !before.sourceKey) return false;
        retire(false, true); opener = returnFocus;
        owner.beforeOpen(); publish();
        const scope = get().scope;
        if (engine !== owner || !scope?.available || !sameImageDialogSource(before, scope)) return false;
        set({ dialog: Object.freeze({ id: ++sessionId, kind }), busy: false, error: '', focus: null }); return true;
      },
      close({ restoreFocus = true } = {}) {
        const target = opener, hadDialog = !!get().dialog, focus = restoreFocus && hadDialog ? requestFocus('return') : null;
        retire(false, true); opener = target; if (focus) set({ focus });
      },
      // Captured native operations use this scalar owner without a recursive
      // context read; explicit native publication handles lifecycle ingress.
      session: () => get().dialog,
      setPrompt(value, { focus = false } = {}) { if (edit({ prompt: value.slice(0, 500) }) && focus) set({ focus: requestFocus('prompt') }); },
      setVectorMode(value) { edit({ vectorMode: imageVectorMode(value) }); },
      setColorCount(value) { edit({ colorCount: boundedImageDialogNumber(value, 2, 16, 8) }); },
      setThreshold(value) { edit({ threshold: boundedImageDialogNumber(value, 0, 100, 50) }); },
      async submit() {
        publish(); const owner = engine, scope = get().scope, dialog = get().dialog;
        if (!owner || !scope?.available || !scope.sourceKey || !dialog || get().busy || dialog.kind === 'edit-prompt' && !get().prompt.trim()) return false;
        const command: ImageDialogCommand = dialog.kind === 'edit-prompt'
          ? Object.freeze({ kind: dialog.kind, prompt: get().prompt.trim() })
          : Object.freeze({ kind: dialog.kind, mode: get().vectorMode, colorCount: get().colorCount, threshold: get().threshold / 100 });
        const record = { ticket: ++generation, kind: dialog.kind, committedSource: null as string | null }; pending = record;
        const owns = () => engine === owner && pending === record && generation === record.ticket && get().dialog?.id === dialog.id;
        const canFinish = () => { if (!owns()) return false; const current = owner.context(); return current.available && sameImageDialogOwner(scope, current); };
        const isCurrent = () => canFinish() && sameImageDialogSource(scope, owner.context());
        set({ busy: true, error: '' });
        try {
          const result = await owner.submit(command, { ...scope, session: dialog, isCurrent, canFinish });
          if (!canFinish()) return false;
          if (result) {
            // A true result is not by itself proof that a replacement source
            // belongs to this request. Native commit publication records the
            // accepted replacement while its transaction owns committing.
            const completed = owner.context();
            if (!sameImageDialogSource(scope, completed) && record.committedSource !== completed.sourceKey) { retire(true, true); publish(); return false; }
            const target = opener, focus = requestFocus('return');
            retire(false, false); opener = target; set({ scope: Object.freeze({ ...owner.context() }), focus }); return true;
          }
          if (!isCurrent()) { retire(true, true); publish(); return false; }
          set({ busy: false }); return false;
        } catch (error) {
          if (!isCurrent()) return false;
          set({ error: error instanceof Error ? error.message : 'The image edit could not be completed.' });
          owner.failed?.(error); return false;
        } finally { if (pending === record) { pending = null; set({ busy: false }); publish(); } }
      },
      returnFocus: () => opener,
      canApplyFocus(id) {
        const request = get().focus; if (!request || request.id !== id) return false;
        const { activeElement, body } = focusEnvironment();
        return !activeElement || activeElement === body || activeElement === request.origin || !activeElement.isConnected;
      },
      consumeFocus(id) { if (get().focus?.id === id) set({ focus: null }); },
    };
  });
}
export const imageDialogStore = createImageDialogStore();
