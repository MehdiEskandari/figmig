import { createStore } from 'zustand/vanilla';
import { normalizeCode } from './form-policy';
import { isSettingsTab, type SettingsTab } from './panel-policy';
import type { SettingsPanelModel } from './panel-types';
interface SettingsPanelState {
  model: SettingsPanelModel | null;
  tab: SettingsTab;
  variant: 'default' | 'notifications';
  suspended: boolean;
  themeOpen: boolean;
  code: string;
  confirmBusy: boolean;
  show(model: SettingsPanelModel, tab: unknown, variant?: string): void;
  update(model: SettingsPanelModel): void;
  close(): void;
  suspend(value: boolean): void;
  navigate(tab: unknown): boolean;
  setThemeOpen(open: boolean): void;
  editCode(code: string): void;
  confirm(command: (code: string) => Promise<boolean>): Promise<void>;
}
export function createSettingsPanelStore() {
  let generation = 0;
  return createStore<SettingsPanelState>((set, get) => ({
    model: null, tab: 'account', variant: 'default', suspended: false, themeOpen: false, code: '', confirmBusy: false,
    show(model, tab, variant = 'default') {
      generation++;
      set({ model, tab: isSettingsTab(tab) ? tab : 'account', variant: variant === 'notifications' ? 'notifications' : 'default', suspended: false, themeOpen: false, code: '', confirmBusy: false });
    },
    update(model) {
      const current = get().model;
      if (!current) return;
      if (current.identity !== model.identity) { get().close(); return; }
      set({ model, ...(!model.security.setupSecret || model.security.enabled ? { code: '' } : {}) });
    },
    close() { generation++; set({ model: null, suspended: false, themeOpen: false, code: '', confirmBusy: false }); },
    suspend(suspended) { set({ suspended, themeOpen: false }); },
    navigate(tab) {
      if (!isSettingsTab(tab) || get().tab === tab || get().suspended) return false;
      generation++; set({ tab, themeOpen: false, code: '', confirmBusy: false }); return true;
    },
    setThemeOpen(themeOpen) { if (get().model && !get().suspended) set({ themeOpen }); },
    editCode(code) { if (!get().confirmBusy) set({ code: normalizeCode(code) }); },
    async confirm(command) {
      const { model, code, confirmBusy, suspended, tab } = get();
      if (!model || suspended || tab !== 'security' || confirmBusy || model.security.confirming || !/^\d{6}$/.test(code)) return;
      const ticket = generation;
      set({ confirmBusy: true });
      try { const accepted = await command(code); if (generation === ticket) set({ confirmBusy: false, ...(accepted ? { code: '' } : {}) }); }
      catch { if (generation === ticket) set({ confirmBusy: false }); }
    },
  }));
}
