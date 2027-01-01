import { createStore } from 'zustand/vanilla';

type Common = { title: string; message: string };
export type DialogRequest = Common & ({ kind: 'alert'; actionLabel: string } | {
  kind: 'confirm'; confirmLabel: string; cancelLabel: string; tone: 'danger' | 'primary'; initialFocus: 'confirm' | 'cancel';
} | {
  kind: 'prompt'; confirmLabel: string; cancelLabel: string; inputLabel: string; initialValue: string; validate?: (value: string) => string;
});
export type DialogResult = string | boolean | null;
interface DialogState {
  model: (DialogRequest & { id: number }) | null;
  draft: string; error: string;
  show(request: DialogRequest): Promise<DialogResult>;
  setDraft(value: string): void;
  submit(): boolean;
  dismiss(kind?: DialogRequest['kind']): void;
}
export function createDialogStore() {
  let serial = 0;
  let resolveActive: ((value: DialogResult) => void) | null = null;
  const settle = (value: DialogResult) => {
    const resolve = resolveActive; resolveActive = null;
    store.setState({ model: null, draft: '', error: '' });
    resolve?.(value);
  };
  const store = createStore<DialogState>()((set, get) => ({
    model: null, draft: '', error: '',
    show: (request) => {
      // Replacing a dialog cancels its pending operation instead of orphaning
      // a confirmation promise or implicitly authorizing the old action.
      get().dismiss();
      return new Promise((resolve) => {
        resolveActive = resolve;
        set({ model: { ...request, id: ++serial }, draft: request.kind === 'prompt' ? request.initialValue : '', error: '' });
      });
    },
    setDraft: (draft) => set({ draft, error: '' }),
    submit: () => {
      const { model, draft } = get();
      if (!model) return false;
      if (model.kind === 'prompt') {
        let error = '';
        try { error = String(model.validate?.(draft) || ''); }
        catch { error = 'Could not validate this value. Please try again.'; }
        if (error) { set({ error }); return false; }
        settle(draft);
      } else settle(model.kind === 'confirm' ? true : null);
      return true;
    },
    dismiss: (kind) => {
      const model = get().model;
      if (!model || (kind && kind !== model.kind)) return;
      settle(model.kind === 'confirm' ? false : null);
    },
  }));
  return store;
}
export const dialogStore = createDialogStore();
