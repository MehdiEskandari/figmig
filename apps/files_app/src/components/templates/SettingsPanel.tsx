import { useLayoutEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { Button, DialogSurface } from '@figmig/ui';
import { settingsTabs, type SettingsTab } from '../../features/settings/panel-policy';
import type { createSettingsPanelStore } from '../../features/settings/panel-store';
import type { SettingsPanelCommands } from '../../features/settings/panel-types';
import { AccountSettingsPanel } from '../organisms/AccountSettingsPanel';
import { CommunitySettingsPanel } from '../organisms/CommunitySettingsPanel';
import { NotificationsSettingsPanel } from '../organisms/NotificationsSettingsPanel';
import { SecuritySettingsPanel } from '../organisms/SecuritySettingsPanel';

export function SettingsPanel({ store, commands, dismiss, navigate }: { store: ReturnType<typeof createSettingsPanelStore>; commands: SettingsPanelCommands; dismiss(): void; navigate(tab: SettingsTab): void }) {
  const { model, tab, variant, suspended, themeOpen, setThemeOpen, code, confirmBusy, editCode, confirm } = useStore(store);
  const scroll = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (scroll.current) scroll.current.scrollTop = 0; }, [tab]);
  if (!model) return null;
  return <div className="files-profile-modal-layer" data-renderer="react" hidden={suspended}>
    <div className="files-settings-modal-backdrop" data-close-profile-modal="" onClick={dismiss} />
    <div className="files-settings-modal-shell" data-settings-modal-variant={variant}>
      <DialogSurface className="files-settings-modal-surface" active={!suspended} aria-labelledby="files-settings-modal-title" initialFocus="[data-settings-tab][aria-selected='true']" onDismiss={() => themeOpen ? setThemeOpen(false) : dismiss()}>
        <h2 className="visually-hidden" id="files-settings-modal-title">Settings</h2>
        <div className="files-settings-modal-topbar"><div className="files-settings-tablist" role="tablist" aria-label="Settings sections" onKeyDown={event => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault(); const index = settingsTabs.findIndex(item => item.id === tab);
          const next = settingsTabs[event.key === 'Home' ? 0 : event.key === 'End' ? settingsTabs.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + settingsTabs.length) % settingsTabs.length]!;
          navigate(next.id); event.currentTarget.querySelector<HTMLButtonElement>(`[data-settings-tab="${next.id}"]`)?.focus();
        }}>{settingsTabs.map(item => <Button key={item.id} className={`files-settings-tab${item.id === tab ? ' is-active' : ''}`} role="tab" id={`files-settings-tab-${item.id}`} aria-selected={item.id === tab} aria-controls={`files-settings-panel-${item.id}`} tabIndex={item.id === tab ? 0 : -1} data-settings-tab={item.id} onClick={() => navigate(item.id)}>{item.label}</Button>)}</div>
          <Button className="files-settings-modal-close" aria-label="Close" data-close-profile-modal="" onClick={dismiss}><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M8.354 7.646 12 11.293l3.646-3.647a.5.5 0 1 1 .708.708L12.707 12l3.647 3.646a.5.5 0 0 1-.708.708L12 12.707l-3.646 3.647a.5.5 0 0 1-.708-.708L11.293 12 7.646 8.354a.5.5 0 1 1 .708-.708Z" fill="currentColor" /></svg></Button>
        </div>
        {model.saveError && <div role="alert" style={{ padding: '8px 16px', fontSize: 12 }}>{model.saveError} <Button onClick={event => commands.action('retry-settings', event.currentTarget)}>Retry</Button></div>}
        <div className="files-settings-modal-scroll" ref={scroll}>{tab === 'account' ? <AccountSettingsPanel model={model} commands={commands} themeOpen={themeOpen} setThemeOpen={setThemeOpen} />
          : tab === 'community' ? <CommunitySettingsPanel model={model} commands={commands} />
          : tab === 'notifications' ? <NotificationsSettingsPanel model={model} commands={commands} />
          : <SecuritySettingsPanel model={model} commands={commands} code={code} busy={confirmBusy || model.security.confirming} editCode={editCode} confirm={() => { void confirm(commands.confirmCode); }} />}</div>
      </DialogSurface>
    </div>
  </div>;
}
