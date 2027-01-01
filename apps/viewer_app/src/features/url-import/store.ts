import { createStore } from 'zustand/vanilla';
import { importViewerDestination, requestUrlImport, validImportSource } from './api';
import type { UrlImportCloseOptions, UrlImportEngine, UrlImportRequest } from './types';
interface State {
  ready: boolean; open: boolean; url: string; submitting: boolean; status: string; tone: '' | 'error' | 'success';
  focus: Readonly<{ sequence: number; target: 'input' | 'return' }>;
  connect(engine: UrlImportEngine): void; publish(): void;
  openModal(returnFocus?: HTMLElement | null): void; toggle(returnFocus?: HTMLElement | null): void;
  close(options?: UrlImportCloseOptions): void; setUrl(value: string): void; submit(): Promise<void>;
  returnFocus(): HTMLElement | null;
}
export function createUrlImportStore(request: UrlImportRequest = requestUrlImport) {
  let engine: UrlImportEngine | null = null, context = '', generation = 0;
  let pending: AbortController | null = null, opener: HTMLElement | null = null;
  return createStore<State>()((set, get) => {
    const requestFocus = (target: 'input' | 'return') => Object.freeze({ sequence: get().focus.sequence + 1, target });
    function retire() { generation++; pending?.abort(); pending = null; }
    function publish() {
      if (!engine) return;
      const next = engine.contextKey();
      if (context === next) return;
      context = next; retire(); opener = null;
      set({ open: false, url: '', submitting: false, status: '', tone: '' });
    }
    return {
      ready: false, open: false, url: '', submitting: false, status: '', tone: '', focus: Object.freeze({ sequence: 0, target: 'input' }),
      connect(next) {
        retire(); engine = next; context = next.contextKey(); opener = null;
        set({ ready: true, open: false, url: '', submitting: false, status: '', tone: '' });
      },
      publish,
      openModal(returnFocus = null) {
        if (!engine) return;
        publish(); engine.closeOtherSurfaces(); retire(); opener = returnFocus;
        set({ open: true, url: get().url.trim() ? get().url : 'https://soft98.ir/', submitting: false, status: '', tone: '', focus: requestFocus('input') });
      },
      toggle(returnFocus = null) { if (get().open) get().close({ focusTrigger: true }); else get().openModal(returnFocus); },
      close({ focusTrigger = false } = {}) {
        retire();
        set({ open: false, submitting: false, status: '', tone: '', ...(focusTrigger ? { focus: requestFocus('return') } : {}) });
      },
      setUrl(url) {
        if (!get().open || get().submitting) return;
        set({ url, ...(get().tone === 'error' ? { status: '', tone: '' as const } : {}) });
      },
      returnFocus: () => opener,
      async submit() {
        if (!engine || !get().open || get().submitting) return;
        publish(); if (!get().open) return;
        const url = validImportSource(get().url);
        if (!url) { set({ status: 'Enter a valid http(s) URL.', tone: 'error', focus: requestFocus('input') }); return; }
        const host = engine, actor = context, ticket = ++generation, controller = new AbortController(); pending = controller;
        const current = () => {
          publish();
          return engine === host && context === actor && generation === ticket && get().open && !controller.signal.aborted;
        };
        set({ submitting: true, status: 'Importing page…', tone: '' });
        try {
          const payload = await request(url, controller.signal);
          if (!current()) return;
          const destination = importViewerDestination(payload, host.origin);
          if (!current()) return;
          set({ status: 'Import complete. Opening viewer…', tone: 'success' });
          if (current()) host.navigate(destination);
        } catch (error) {
          if (!current()) return;
          set({ submitting: false, status: error instanceof Error ? error.message : 'Import failed. Please try again.', tone: 'error' });
        } finally {
          if (pending === controller) pending = null;
        }
      },
    };
  });
}
export const urlImportStore = createUrlImportStore();
