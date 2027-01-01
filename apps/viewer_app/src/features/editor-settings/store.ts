import { createStore } from 'zustand/vanilla';
import type { EditorSettingsConfiguration, ProductSettings, SettingsDraft, SettingsFailure, SettingsTab } from './types';
import { ACTIVE_TAB_KEY, OWNER_SESSION_KEY, fieldLocked, isSettingsTab, nextSettingsTab, settingsDraft, settingsPayload, smsSandboxPreset } from './policy';
import { createEditorSettingsRepository, SettingsRequestError } from './repository';
type TestAction = 'sms-credentials' | 'sms-delivery' | 'billing-test';
interface Message { message: string; tone: 'success' | 'error' | 'loading' | '' }
interface EditorSettingsState {
  ready: boolean; open: boolean; loading: boolean; busy: boolean; activeTab: SettingsTab;
  data: ProductSettings | null; draft: SettingsDraft; error: SettingsFailure | null;
  status: Message | null; result: Message | null; apiBase: string;
  returnFocus: HTMLElement | null; focus: { sequence: number; target: 'dialog' | 'tab' | 'api-key' | 'return' };
  connect(configuration: EditorSettingsConfiguration): void; disconnect(): void;
  openModal(tab?: string): void; close(): void; load(): Promise<void>; ownerChanged(): void; refreshOwner(): void;
  selectTab(tab: string, options?: { focus?: boolean }): void; navigateTab(key: string): void;
  change(name: string, value: string | boolean): void;
  save(): Promise<void>; runTest(action: TestAction): Promise<void>; applySandboxDefaults(): void; copyWebhookUrl(): Promise<void>;
}
export function createEditorSettingsStore() {
  let configuration: EditorSettingsConfiguration | null = null, repository: ReturnType<typeof createEditorSettingsRepository> | null = null;
  let epoch = 0, controller: AbortController | null = null, ownerFingerprint: string | null = null;
  function currentOwner() { try { return configuration?.storage?.getItem(OWNER_SESSION_KEY) || null; } catch { return null; } }
  return createStore<EditorSettingsState>()((set, get) => {
    const focus = (target: EditorSettingsState['focus']['target']) => ({ sequence: get().focus.sequence + 1, target });
    function retire() { epoch++; controller?.abort(); controller = null; }
    function begin() { retire(); controller = new AbortController(); const ticket = epoch, signal = controller.signal; return { signal, current: () => ticket === epoch && get().open && !signal.aborted }; }
    function failure(error: unknown): SettingsFailure { return error instanceof SettingsRequestError ? { code: error.code, message: error.message } : { code: 'request', message: error instanceof Error ? error.message : 'Could not complete the settings request.' }; }
    function authFailure(error: unknown) {
      const result = failure(error);
      if (!['owner_session_required', 'session_changed'].includes(result.code)) return false;
      set({ data: null, draft: {}, error: result, result: null, status: null, focus: focus('dialog') }); return true;
    }
    function clearDraftSecrets(draft: SettingsDraft): SettingsDraft {
      return Object.fromEntries(Object.entries(draft).map(([name, value]) => [name, ['api_key', 'secret_key', 'webhook_secret'].includes(name) ? '' : value]));
    }
    return {
      ready: false, open: false, loading: false, busy: false, activeTab: 'general', data: null, draft: {}, error: null, status: null, result: null, apiBase: '', returnFocus: null, focus: { sequence: 0, target: 'dialog' },
      connect(next) {
        retire(); configuration = next; repository = createEditorSettingsRepository(next); ownerFingerprint = currentOwner();
        let activeTab: SettingsTab = 'general'; try { const saved = next.storage?.getItem(ACTIVE_TAB_KEY); if (isSettingsTab(saved)) activeTab = saved; } catch { /* optional */ }
        set({ ready: true, open: false, loading: false, busy: false, activeTab, data: null, draft: {}, error: null, status: null, result: null, apiBase: repository.apiBase, returnFocus: null });
      },
      disconnect() { retire(); configuration = null; repository = null; set({ ready: false, open: false, loading: false, busy: false, data: null, draft: {}, error: null, status: null, result: null, returnFocus: null }); },
      openModal(tab) {
        if (!repository) return;
        if (get().open) { if (isSettingsTab(tab)) get().selectTab(tab, { focus: true }); return; }
        const activeTab = isSettingsTab(tab) ? tab : get().activeTab;
        const activeElement = globalThis.document?.activeElement;
        const returnFocus = typeof HTMLElement !== 'undefined' && activeElement instanceof HTMLElement ? activeElement : null;
        set({ open: true, activeTab, data: null, draft: {}, error: null, status: null, result: null, returnFocus, focus: focus('dialog') });
        void get().load();
      },
      close() {
        if (!get().open) return;
        retire(); set({ open: false, loading: false, busy: false, data: null, draft: {}, error: null, status: null, result: null, focus: focus('return') });
      },
      async load() {
        if (!repository || !get().open) return;
        ownerFingerprint = currentOwner();
        const operation = begin(); set({ loading: true, busy: false, data: null, draft: {}, error: null, status: null, result: null, focus: focus('dialog') });
        try {
          const data = await repository.load(operation.signal);
          if (operation.current()) set({ data, draft: settingsDraft(data, get().activeTab) });
        } catch (error) {
          if (operation.current()) set({ error: failure(error), data: null, draft: {} });
        } finally {
          if (operation.current()) set({ loading: false });
        }
      },
      refreshOwner() { if (currentOwner() !== ownerFingerprint) get().ownerChanged(); },
      ownerChanged() {
        ownerFingerprint = currentOwner();
        retire(); set({ loading: false, busy: false, data: null, draft: {}, error: null, status: null, result: null });
        if (get().open) void get().load();
      },
      selectTab(tab, { focus: focusTab = false } = {}) {
        if (!isSettingsTab(tab) || !get().open || !get().data || tab === get().activeTab) return;
        // A tab switch discards the old form just as the existing UI did, but
        // also retires its request and private secret draft before another form appears.
        retire(); const data = get().data!;
        set({ activeTab: tab, loading: false, busy: false, draft: settingsDraft(data, tab), status: null, result: null, ...(focusTab ? { focus: focus('tab') } : {}) });
        try { configuration?.storage?.setItem(ACTIVE_TAB_KEY, tab); } catch { /* optional */ }
      },
      navigateTab(key) { get().selectTab(nextSettingsTab(get().activeTab, key), { focus: true }); },
      change(name, value) {
        if (currentOwner() !== ownerFingerprint) { get().ownerChanged(); return; }
        if (!get().open || get().busy || !Object.hasOwn(get().draft, name) || fieldLocked(get().data, get().activeTab, name) || typeof value !== typeof get().draft[name]) return;
        set({ draft: { ...get().draft, [name]: value }, status: null });
      },
      async save() {
        if (currentOwner() !== ownerFingerprint) { get().ownerChanged(); return; }
        if (!repository || !get().open || !get().data || get().busy || get().loading) return;
        const section = get().activeTab, payload = settingsPayload(section, get().draft, get().data!);
        const operation = begin(); let saved = false;
        // Disabling the focused submit/test button can move browser focus to
        // body. Keep the dialog keyboard boundary active while requests run.
        set({ busy: true, status: { message: 'Saving…', tone: 'loading' }, result: null, focus: focus('dialog') });
        try {
          const result = await repository.save(section, payload, operation.signal);
          if (!operation.current()) return;
          saved = true; set({ draft: clearDraftSecrets(get().draft) }); configuration?.notify(result.message || 'Settings saved.');
          const data = await repository.load(operation.signal);
          if (operation.current()) set({ data, draft: settingsDraft(data, section), error: null, status: null });
        } catch (error) {
          if (operation.current() && !authFailure(error)) set({ status: { message: `${saved ? 'Settings were saved, but refreshing failed. ' : ''}${failure(error).message}`, tone: 'error' } });
        } finally { if (operation.current()) set({ busy: false }); }
      },
      async runTest(action) {
        if (currentOwner() !== ownerFingerprint) { get().ownerChanged(); return; }
        if (!repository || !get().open || !get().data || get().busy || get().loading || (action === 'billing-test' ? get().activeTab !== 'billing' : get().activeTab !== 'sms')) return;
        const operation = begin(), billing = action === 'billing-test', delivery = action === 'sms-delivery';
        const phoneValue = get().draft.test_phone;
        const phone = typeof phoneValue === 'string' ? phoneValue : '';
        set({ busy: true, result: { message: billing ? 'Checking Stripe…' : delivery ? 'Sending verification test…' : 'Checking SMS.ir credentials…', tone: 'loading' }, focus: focus('dialog') });
        try {
          const result = await repository.test(action, phone, operation.signal);
          if (!operation.current()) return;
          const message = billing ? `${result.message || 'Stripe is connected.'}${result.account_id ? ` Account ${result.account_id}.` : ''}` : `${result.message || 'SMS.ir is connected.'}${result.credit === undefined ? '' : ` Credit: ${result.credit}.`}`;
          set({ result: { message, tone: 'success' } });
        } catch (error) { if (operation.current() && !authFailure(error)) set({ result: { message: failure(error).message, tone: 'error' } }); }
        finally { if (operation.current()) set({ busy: false }); }
      },
      applySandboxDefaults() {
        if (!get().open || get().activeTab !== 'sms' || !get().data || get().busy) return;
        const draft = { ...get().draft };
        for (const [name, value] of Object.entries(smsSandboxPreset())) if (!fieldLocked(get().data, 'sms', name)) draft[name] = value;
        set({ draft, ...(fieldLocked(get().data, 'sms', 'api_key') ? {} : { focus: focus('api-key') }) });
        configuration?.notify('SMS.ir sandbox defaults applied. Add the Sandbox API key, then save.');
      },
      async copyWebhookUrl() {
        if (!configuration || !get().open || !get().data) return;
        const ticket = epoch, url = `${get().apiBase}${get().data!.billing.webhook_path}`;
        try { await configuration.copyText(url); if (get().open && ticket === epoch) configuration.notify('Webhook URL copied.'); }
        catch { if (get().open && ticket === epoch) configuration.notify('Clipboard access was unavailable.'); }
      },
    };
  });
}
export const editorSettingsStore = createEditorSettingsStore();
