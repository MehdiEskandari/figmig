import { createStore } from 'zustand/vanilla';
import { submitSettingsForm } from './form-api';
import { allowedScopes, normalizeCode, validSettingsDraft } from './form-policy';
import type { SettingsDraft, SettingsFormHost, SettingsFormModel } from './form-types';

const freshDraft = (email = ''): SettingsDraft => ({ handle: '', email, password: '', newPassword: '', confirmPassword: '', code: '', tokenName: '', expiration: '1-day', scopes: [] });
interface FormState {
  model: SettingsFormModel | null;
  draft: SettingsDraft;
  emailSent: boolean;
  busy: boolean;
  error: string;
  open(model: SettingsFormModel): void;
  close(force?: boolean, reason?: 'close' | 'saved' | 'identity'): boolean;
  edit(key: Exclude<keyof SettingsDraft, 'scopes'>, value: string): void;
  toggleScope(scope: string): void;
  submit(): Promise<void>;
}
export function createSettingsFormStore(host: SettingsFormHost, now = Date.now) {
  let generation = 0;
  let pending: AbortController | null = null;
  return createStore<FormState>((set, get) => ({
    model: null, draft: freshDraft(), emailSent: false, busy: false, error: '',
    open(model) {
      generation++; pending?.abort(); pending = null;
      set({ model: { ...model }, draft: freshDraft(model.email), emailSent: false, busy: false, error: '' });
    },
    close(force = false, reason = 'close') {
      const { model, busy } = get();
      if (!model || (busy && !force)) return false;
      generation++; pending?.abort(); pending = null;
      set({ model: null, draft: freshDraft(), emailSent: false, busy: false, error: '' });
      host.dismissed(model.kind, reason);
      return true;
    },
    edit(key, value) {
      const state = get();
      if (!state.model || state.busy || (state.emailSent && key !== 'code')) return;
      set({ draft: { ...state.draft, [key]: key === 'code' ? normalizeCode(value) : value }, error: '' });
    },
    toggleScope(scope) {
      const state = get();
      if (state.model?.kind !== 'token' || state.busy || !allowedScopes.has(scope)) return;
      set({ draft: { ...state.draft, scopes: state.draft.scopes.includes(scope) ? state.draft.scopes.filter(item => item !== scope) : [...state.draft.scopes, scope] }, error: '' });
    },
    async submit() {
      const { model, draft, emailSent, busy } = get();
      if (!model || busy) return;
      if (!model.identity || host.identity() !== model.identity) { get().close(true, 'identity'); return; }
      if (!validSettingsDraft(model, draft, emailSent)) return;
      const ticket = generation;
      const controller = new AbortController(); pending = controller;
      const current = () => generation === ticket && get().model === model && !controller.signal.aborted;
      const sameIdentity = () => {
        if (!current()) return false;
        if (host.identity() !== model.identity) { get().close(true, 'identity'); return false; }
        return true;
      };
      set({ busy: true, error: '' });
      try {
        const result = await submitSettingsForm(host.request, model, { ...draft, scopes: [...draft.scopes] }, emailSent, controller.signal, now());
        if (!sameIdentity()) return;
        if (result.kind === 'email-code-sent') {
          pending = null;
          set({ busy: false, emailSent: true, draft: { ...draft, email: draft.email.trim().toLowerCase(), password: '', code: '' } });
          return;
        }
        host.commit(result);
        // No caller can keep an already submitted password in the closed store.
        get().close(true, 'saved');
      } catch (error) {
        if (!sameIdentity()) return;
        pending = null;
        set({ busy: false, error: error instanceof Error ? error.message : 'Could not save changes. Try again.',
          ...(model.kind === 'two-factor' ? { draft: { ...draft, password: '' } } : {}) });
      }
    },
  }));
}
