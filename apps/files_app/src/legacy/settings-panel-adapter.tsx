import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { SettingsPanel } from '../components/templates/SettingsPanel';
import { createSettingsPanelStore } from '../features/settings/panel-store';
import { isSettingsTab, type SettingsTab } from '../features/settings/panel-policy';
import type { SettingsPanelCommands, SettingsPanelModel } from '../features/settings/panel-types';

const store = createSettingsPanelStore();
let host: (SettingsPanelCommands & { closed(): void }) | null = null;
let returnFocus: HTMLElement | null = null;
let element: HTMLElement | null = null;
const commands: SettingsPanelCommands = {
  action: (action, opener) => host?.action(action, opener),
  tabChanged: tab => host?.tabChanged(tab), toggle: (key, value) => host?.toggle(key, value),
  choose: (group, value) => host?.choose(group, value), theme: mode => host?.theme(mode),
  confirmCode: code => host?.confirmCode(code) || Promise.resolve(false), modalChanged: () => host?.modalChanged(),
};
export function connectSettingsPanel(next: NonNullable<typeof host>) { host = next; }
export function mountSettingsPanel(node: HTMLElement) {
  element = node;
  const root = createRoot(node);
  flushSync(() => root.render(<SettingsPanel store={store} commands={commands} dismiss={() => closeSettingsPanel()} navigate={navigate} />));
}
function navigate(tab: SettingsTab) {
  let changed = false; flushSync(() => { changed = store.getState().navigate(tab); });
  if (changed) commands.tabChanged(tab);
}
export function showSettingsPanel(model: SettingsPanelModel, options: { tab?: string; variant?: string; opener?: HTMLElement | null } = {}) {
  returnFocus = options.opener || null;
  flushSync(() => store.getState().show(model, options.tab, options.variant)); commands.modalChanged();
  commands.tabChanged(store.getState().tab);
}
export function updateSettingsPanel(model: SettingsPanelModel, focusSelector?: string | null) {
  const open = isSettingsPanelOpen();
  flushSync(() => store.getState().update(model));
  if (open && !isSettingsPanelOpen()) { returnFocus = null; host?.closed(); commands.modalChanged(); }
  if (focusSelector && !store.getState().suspended) element?.querySelector<HTMLElement>(focusSelector)?.focus({ preventScroll: true });
}
export function closeSettingsPanel({ restoreFocus = true } = {}) {
  if (!isSettingsPanelOpen()) return;
  flushSync(() => store.getState().close()); host?.closed(); commands.modalChanged();
  if (restoreFocus && returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  returnFocus = null;
}
export function suspendSettingsPanel(suspended = true) { flushSync(() => store.getState().suspend(suspended)); }
export function resumeSettingsPanel(tab?: string, focusSelector?: string) {
  flushSync(() => { store.getState().suspend(false); if (isSettingsTab(tab)) store.getState().navigate(tab); });
  if (focusSelector) element?.querySelector<HTMLElement>(focusSelector)?.focus({ preventScroll: true });
}
export function isSettingsPanelOpen() { return !!store.getState().model; }
export function getSettingsTab() { return store.getState().tab; }
