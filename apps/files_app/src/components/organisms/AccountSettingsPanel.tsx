import { Avatar, Button } from '@figmig/ui';
import { SettingsCheckbox, SettingsDivider, SettingsField, SettingsLink } from '../molecules/SettingsControls';
import type { SettingsAction, SettingsPanelCommands, SettingsPanelModel } from '../../features/settings/panel-types';

export function AccountSettingsPanel({ model, commands, themeOpen, setThemeOpen }: { model: SettingsPanelModel; commands: SettingsPanelCommands; themeOpen: boolean; setThemeOpen(open: boolean): void }) {
  const link = (label: string, action: SettingsAction) => <SettingsLink label={label} action={action} commands={commands} />;
  const themes = [{ id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' }, { id: 'system', label: 'System theme' }] as const;
  return <div className="files-settings-account-layout" id="files-settings-panel-account" role="tabpanel" aria-labelledby="files-settings-tab-account">
    <div className="files-settings-avatar-column"><div className="files-settings-avatar-frame"><Avatar {...model.account.avatar} className="files-settings-avatar" fontSize="32px" /></div><SettingsLink label="Edit" action="edit-avatar" center commands={commands} /></div>
    <div className="files-settings-content-column">
      <div className="files-settings-section-stack">
        <SettingsField label="Name" value={model.account.name}>{link('Change name', 'change-name')}</SettingsField>
        <SettingsField label="Email" value={model.account.email}>{link('Change email', 'change-email')}</SettingsField>
        <SettingsField label="Role" value={model.account.role || '—'}>{link('Change role', 'change-role')}</SettingsField>
      </div><SettingsDivider />
      <section className="files-settings-section files-settings-upgrade-section"><p className="files-settings-section-title">Upgrade Figmig plan</p><p className="files-settings-section-copy">Upgrade plan for unlimited design files in teams.</p>{link('View plans', 'view-plans')}</section><SettingsDivider />
      <section className="files-settings-section"><h3 className="files-settings-section-title">Your spaces</h3><p className="files-settings-section-copy files-settings-inline-copy">{link('Learn', 'your-spaces')} what products are included in each seat.</p></section><SettingsDivider />
      <SettingsField label="Language" value={model.account.language}>{link('Change language', 'change-language')}</SettingsField><SettingsDivider />
      <section className="files-settings-field files-settings-select-field"><h3 className="files-settings-field-label">Theme</h3>
        <div className="files-settings-select-wrap" onKeyDown={event => { if (themeOpen && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setThemeOpen(false); event.currentTarget.querySelector<HTMLButtonElement>('[role="combobox"]')?.focus(); } }}>
          <Button className="files-settings-select" role="combobox" aria-controls="files-settings-theme-list" aria-expanded={themeOpen} data-settings-action="theme-picker" onClick={() => setThemeOpen(!themeOpen)}>{model.theme === 'system' ? 'System theme' : model.theme === 'light' ? 'Light' : 'Dark'}</Button>
          {themeOpen && <div className="files-settings-select-menu" id="files-settings-theme-list" role="listbox" aria-label="Theme">{themes.map(item => <Button key={item.id} className={`files-settings-select-option${item.id === model.theme ? ' is-selected' : ''}`} role="option" aria-selected={item.id === model.theme} data-settings-theme-mode={item.id} onClick={event => { commands.theme(item.id); setThemeOpen(false); event.currentTarget.closest('.files-settings-select-wrap')?.querySelector<HTMLButtonElement>('[role="combobox"]')?.focus(); }}>{item.id === model.theme && <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M11.584 3.723a.5.5 0 0 1 .832.554l-5 7.5a.502.502 0 0 1-.77.077l-3-3a.5.5 0 0 1 .708-.708l2.568 2.569z" fill="currentColor" /></svg>}<span>{item.label}</span></Button>)}</div>}
        </div>
      </section><SettingsDivider />
      <section className="files-settings-section"><SettingsCheckbox name="enhanceContrast" label="Enhance contrast" checked={model.toggles.enhanceContrast} commands={commands} /><p className="files-settings-section-copy files-settings-section-copy--indented">When enabled, contrast between text and controls and their backgrounds will be increased</p></section><SettingsDivider />
      <section className="files-settings-section"><h3 className="files-settings-section-title">New features</h3><div className="files-settings-inline-row"><span className="files-settings-inline-value">Closed captions</span><span className="files-settings-badge">Beta</span></div><p className="files-settings-section-copy files-settings-inline-copy">Learn more about captioning {link('here', 'learn-closed-captions')}</p></section><SettingsDivider />
      <section className="files-settings-section"><h3 className="files-settings-section-title">Fonts</h3><p className="files-settings-section-copy">Figmig needs access to your local network to enable local fonts.</p>{link(model.localFontsEnabled ? 'Refresh local fonts' : 'Allow apps on device…', model.localFontsEnabled ? 'refresh-local-fonts' : 'use-local-fonts')}</section><SettingsDivider />
      <section className="files-settings-section"><h3 className="files-settings-section-title">Your uploaded fonts</h3><p className="files-settings-section-copy">Upload fonts for your personal use with a paid plan.</p>{link('View plans', 'view-plans')}</section><SettingsDivider />
      <section className="files-settings-section"><h3 className="files-settings-section-title">Library</h3><p className="files-settings-section-copy files-settings-inline-copy">{link('Enable libraries', 'enable-libraries')} for all files in your drafts</p></section><SettingsDivider />
      <section className="files-settings-section"><h3 className="files-settings-section-title">Account</h3><SettingsLink label="Delete account" action="delete-account" danger commands={commands} /></section>
    </div>
  </div>;
}
